import { pool } from "../db/pool.js";

// Phase 4 audit log. Recording is fire-and-forget with a catch: an audit
// failure must never fail the request it describes. Callers do not await.
export interface AuditEntry {
  tenantId: string;
  actorUserId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  meta?: Record<string, unknown>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function recordAudit(entry: AuditEntry): void {
  // Non-uuid actors (e.g. "ai") are stored as NULL, with the label in meta.
  const actor =
    entry.actorUserId && UUID_RE.test(entry.actorUserId)
      ? entry.actorUserId
      : null;
  const meta = {
    ...(entry.meta ?? {}),
    ...(entry.actorUserId && !actor ? { actor: entry.actorUserId } : {}),
  };
  void pool
    .query(
      `INSERT INTO audit_log (tenant_id, actor_user_id, action, entity, entity_id, meta)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        entry.tenantId,
        actor,
        entry.action,
        entry.entity,
        entry.entityId ?? null,
        JSON.stringify(meta),
      ],
    )
    .catch((err: unknown) => {
      console.error(
        `Audit log write failed (${entry.action}):`,
        err instanceof Error ? err.message : err,
      );
    });
}

export interface AuditRow {
  id: string;
  tenant_id: string;
  actor_user_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  meta: Record<string, unknown>;
  created_at: Date;
}

export async function listAuditLog(
  tenantId: string,
  limit: number,
  offset: number,
): Promise<{ items: AuditRow[]; total: number }> {
  const [rows, count] = await Promise.all([
    pool.query<AuditRow>(
      `SELECT id, tenant_id, actor_user_id, action, entity, entity_id, meta, created_at
       FROM audit_log
       WHERE tenant_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset],
    ),
    pool.query<{ total: string }>(
      "SELECT count(*) AS total FROM audit_log WHERE tenant_id = $1",
      [tenantId],
    ),
  ]);
  return { items: rows.rows, total: Number(count.rows[0]!.total) };
}

export function toAuditEntry(r: AuditRow) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    actorUserId: r.actor_user_id,
    action: r.action,
    entity: r.entity,
    entityId: r.entity_id,
    meta: r.meta,
    createdAt: r.created_at,
  };
}
