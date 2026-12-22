import { pool } from "../db/pool.js";
import { slugify, uniqueSlug } from "../util/slug.js";
import type { Role } from "./roles.js";

export interface UserRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  password_hash: string | null;
  google_id: string | null;
  role: Role;
  tenant_subdomain: string | null;
}

export interface PublicUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: Role;
  subdomain: string | null;
}

export function toPublicUser(u: UserRow): PublicUser {
  return {
    id: u.id,
    tenantId: u.tenant_id,
    name: u.name,
    email: u.email,
    role: u.role,
    subdomain: u.tenant_subdomain,
  };
}

const COLUMNS =
  "users.id, users.tenant_id, users.name, users.email, users.password_hash, users.google_id, users.role, tenants.subdomain AS tenant_subdomain";
const FROM = "users JOIN tenants ON tenants.id = users.tenant_id";

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE lower(users.email) = lower($1)`,
    [email],
  );
  return res.rows[0] ?? null;
}

export async function findUserById(id: string): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE users.id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function findUserByGoogleId(
  googleId: string,
): Promise<UserRow | null> {
  const res = await pool.query<UserRow>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE users.google_id = $1`,
    [googleId],
  );
  return res.rows[0] ?? null;
}

export class EmailTakenError extends Error {}

// Every new signup creates its own tenant and becomes its owner. The tenant
// gets a unique subdomain slug from the agency name (public chat lives at
// /chat/<subdomain>); conflicts get -2, -3, ... suffixes.
export async function createOwnerWithTenant(input: {
  name: string;
  email: string;
  tenantName: string;
  passwordHash?: string;
  googleId?: string;
}): Promise<UserRow> {
  // Two signups racing for the same slug: the loser retries with the next
  // suffix. Email conflicts are not retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await createOwnerWithTenantOnce(input);
    } catch (err) {
      const e = err as { code?: string; constraint?: string };
      if (e.code === "23505" && e.constraint === "tenants_subdomain_key") {
        continue;
      }
      throw err;
    }
  }
  throw new Error("Could not allocate a unique subdomain");
}

async function createOwnerWithTenantOnce(input: {
  name: string;
  email: string;
  tenantName: string;
  passwordHash?: string;
  googleId?: string;
}): Promise<UserRow> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ subdomain: string }>(
      "SELECT subdomain FROM tenants WHERE subdomain IS NOT NULL",
    );
    const subdomain = uniqueSlug(
      slugify(input.tenantName),
      new Set(existing.rows.map((r) => r.subdomain)),
    );
    const tenant = await client.query<{ id: string }>(
      "INSERT INTO tenants (name, subdomain) VALUES ($1, $2) RETURNING id",
      [input.tenantName, subdomain],
    );
    const user = await client.query<UserRow>(
      `INSERT INTO users (tenant_id, name, email, password_hash, google_id, role)
       VALUES ($1, $2, $3, $4, $5, 'owner')
       RETURNING id, tenant_id, name, email, password_hash, google_id, role`,
      [
        tenant.rows[0]!.id,
        input.name,
        input.email,
        input.passwordHash ?? null,
        input.googleId ?? null,
      ],
    );
    await client.query("COMMIT");
    return { ...user.rows[0]!, tenant_subdomain: subdomain };
  } catch (err) {
    await client.query("ROLLBACK");
    if ((err as { code?: string }).code === "23505")
      throw new EmailTakenError();
    throw err;
  } finally {
    client.release();
  }
}
