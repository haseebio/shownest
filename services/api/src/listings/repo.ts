import { pool } from "../db/pool.js";
import type {
  CreateListingInput,
  ListQuery,
  UpdateListingInput,
} from "./schema.js";

const COLUMNS =
  "id, tenant_id, agent_id, title, area, city, type, purpose, price_aed, beds, baths, size_sqft, description, photos, status, created_at, updated_at";

export interface ListingRow {
  id: string;
  tenant_id: string;
  agent_id: string;
  title: string;
  area: string;
  city: string;
  type: string;
  purpose: string;
  price_aed: number;
  beds: number | null;
  baths: number | null;
  size_sqft: number | null;
  description: string | null;
  photos: string[];
  status: string;
  created_at: Date;
  updated_at: Date;
}

export function toListing(r: ListingRow) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    agentId: r.agent_id,
    title: r.title,
    area: r.area,
    city: r.city,
    type: r.type,
    purpose: r.purpose,
    priceAed: r.price_aed,
    beds: r.beds,
    baths: r.baths,
    sizeSqft: r.size_sqft,
    description: r.description,
    photos: r.photos,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// Every query below filters by tenant_id. Never add a query without it.

export async function insertListing(
  tenantId: string,
  agentId: string,
  input: CreateListingInput,
): Promise<ListingRow> {
  const res = await pool.query<ListingRow>(
    `INSERT INTO listings
       (tenant_id, agent_id, title, area, city, type, purpose, price_aed, beds, baths,
        size_sqft, description, photos, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING ${COLUMNS}`,
    [
      tenantId,
      agentId,
      input.title,
      input.area,
      input.city,
      input.type,
      input.purpose,
      input.priceAed,
      input.beds,
      input.baths,
      input.sizeSqft,
      input.description,
      input.photos,
      input.status,
    ],
  );
  return res.rows[0]!;
}

export async function getListing(
  tenantId: string,
  id: string,
): Promise<ListingRow | null> {
  const res = await pool.query<ListingRow>(
    `SELECT ${COLUMNS} FROM listings WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId],
  );
  return res.rows[0] ?? null;
}

export async function listListings(tenantId: string, q: ListQuery) {
  const where = ["tenant_id = $1"];
  const params: unknown[] = [tenantId];
  const add = (clause: string, value: unknown) => {
    params.push(value);
    where.push(clause.replace("?", `$${params.length}`));
  };

  if (q.area) add("area ILIKE ?", `%${q.area.replace(/[\\%_]/g, "\\$&")}%`);
  if (q.type) add("type = ?", q.type);
  if (q.purpose) add("purpose = ?", q.purpose);
  if (q.status) add("status = ?", q.status);
  if (q.minPrice !== undefined) add("price_aed >= ?", q.minPrice);
  if (q.maxPrice !== undefined) add("price_aed <= ?", q.maxPrice);

  const whereSql = where.join(" AND ");
  const [rows, count] = await Promise.all([
    pool.query<ListingRow>(
      `SELECT ${COLUMNS} FROM listings WHERE ${whereSql}
       ORDER BY created_at DESC, id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, q.offset],
    ),
    pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM listings WHERE ${whereSql}`,
      params,
    ),
  ]);
  return { items: rows.rows, total: Number(count.rows[0]!.total) };
}

const COLUMN_FOR: Record<keyof UpdateListingInput, string> = {
  title: "title",
  area: "area",
  city: "city",
  type: "type",
  purpose: "purpose",
  priceAed: "price_aed",
  beds: "beds",
  baths: "baths",
  sizeSqft: "size_sqft",
  description: "description",
  photos: "photos",
  status: "status",
};

export async function updateListing(
  tenantId: string,
  id: string,
  patch: UpdateListingInput,
): Promise<ListingRow | null> {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const key of Object.keys(COLUMN_FOR) as (keyof UpdateListingInput)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    params.push(value);
    sets.push(`${COLUMN_FOR[key]} = $${params.length}`);
  }
  sets.push("updated_at = now()");
  params.push(id, tenantId);
  const res = await pool.query<ListingRow>(
    `UPDATE listings SET ${sets.join(", ")}
     WHERE id = $${params.length - 1} AND tenant_id = $${params.length}
     RETURNING ${COLUMNS}`,
    params,
  );
  return res.rows[0] ?? null;
}

export async function deleteListing(
  tenantId: string,
  id: string,
): Promise<boolean> {
  const res = await pool.query(
    "DELETE FROM listings WHERE id = $1 AND tenant_id = $2",
    [id, tenantId],
  );
  return (res.rowCount ?? 0) > 0;
}
