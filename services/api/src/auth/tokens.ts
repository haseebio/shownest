import { createHmac, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import type { PoolClient } from "pg";
import { z } from "zod";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { ROLES, type Role } from "./roles.js";

export const ACCESS_TOKEN_SECONDS = 15 * 60;
const REFRESH_TOKEN_DAYS = 7;

const claimsSchema = z.object({
  sub: z.string().min(1),
  tenantId: z.string().min(1),
  role: z.enum(ROLES),
});

export function signAccessToken(user: {
  id: string;
  tenant_id: string;
  role: Role;
}): string {
  return jwt.sign(
    { tenantId: user.tenant_id, role: user.role },
    config.JWT_ACCESS_SECRET,
    {
      algorithm: "HS256",
      subject: user.id,
      expiresIn: ACCESS_TOKEN_SECONDS,
    },
  );
}

export function verifyAccessToken(token: string) {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
    algorithms: ["HS256"],
  });
  return claimsSchema.parse(decoded);
}

// Refresh tokens are random opaque strings. Only a keyed hash is stored.
export function hashRefreshToken(raw: string): string {
  return createHmac("sha256", config.JWT_REFRESH_SECRET)
    .update(raw)
    .digest("hex");
}

async function insertRefreshToken(
  client: PoolClient,
  userId: string,
): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await client.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [userId, hashRefreshToken(raw), REFRESH_TOKEN_DAYS],
  );
  return raw;
}

export async function issueRefreshToken(userId: string): Promise<string> {
  const client = await pool.connect();
  try {
    return await insertRefreshToken(client, userId);
  } finally {
    client.release();
  }
}

// Single-use rotation. Returns null if the token is unknown, expired or already used.
// Presenting an already-used token revokes every session of that user.
export async function rotateRefreshToken(
  raw: string,
): Promise<{ userId: string; refreshToken: string } | null> {
  const hash = hashRefreshToken(raw);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const used = await client.query<{ user_id: string }>(
      `UPDATE refresh_tokens SET revoked_at = now()
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [hash],
    );
    const row = used.rows[0];
    if (!row) {
      const reused = await client.query<{ user_id: string }>(
        "SELECT user_id FROM refresh_tokens WHERE token_hash = $1 AND revoked_at IS NOT NULL",
        [hash],
      );
      const reusedRow = reused.rows[0];
      if (reusedRow) {
        await client.query(
          "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
          [reusedRow.user_id],
        );
      }
      await client.query("COMMIT");
      return null;
    }
    const refreshToken = await insertRefreshToken(client, row.user_id);
    await client.query("COMMIT");
    return { userId: row.user_id, refreshToken };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function revokeRefreshToken(raw: string): Promise<void> {
  await pool.query(
    "UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
    [hashRefreshToken(raw)],
  );
}
