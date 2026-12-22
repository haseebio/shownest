import { pool } from "../db/pool.js";
import { enqueueFollowUp } from "../queue/followups.js";
import type {
  ListFollowUpsQuery,
  ListViewingsQuery,
  ViewingStatus,
} from "./schema.js";

// Viewings + follow-ups. Every query is scoped to tenant_id except the
// internal due-list (worker polls across tenants, internal-key auth).
// Never add a dashboard query without the tenant scope.

export interface ViewingRow {
  id: string;
  tenant_id: string;
  listing_id: string;
  lead_id: string;
  agent_id: string | null;
  scheduled_at: Date;
  status: ViewingStatus;
  no_show_risk: number | null;
  created_at: Date;
  updated_at: Date;
}

const VIEWING_COLUMNS =
  "id, tenant_id, listing_id, lead_id, agent_id, scheduled_at, status, no_show_risk, created_at, updated_at";

export function toViewing(r: ViewingRow) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    listingId: r.listing_id,
    leadId: r.lead_id,
    agentId: r.agent_id,
    scheduledAt: r.scheduled_at,
    status: r.status,
    noShowRisk: r.no_show_risk,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listViewings(tenantId: string, q: ListViewingsQuery) {
  const where = ["v.tenant_id = $1"];
  const params: unknown[] = [tenantId];
  if (q.status) {
    params.push(q.status);
    where.push(`v.status = $${params.length}`);
  }
  const whereSql = where.join(" AND ");
  const [rows, count] = await Promise.all([
    pool.query<{
      id: string;
      lead_id: string;
      lead_name: string | null;
      listing_id: string;
      listing_title: string;
      scheduled_at: Date;
      status: ViewingStatus;
      no_show_risk: number | null;
      created_at: Date;
    }>(
      `SELECT v.id, v.lead_id, COALESCE(l.name, l.phone, l.email) AS lead_name, v.listing_id,
              li.title AS listing_title, v.scheduled_at, v.status,
              v.no_show_risk, v.created_at
       FROM viewings v
       JOIN leads l ON l.id = v.lead_id
       JOIN listings li ON li.id = v.listing_id
       WHERE ${whereSql}
       ORDER BY v.scheduled_at ASC, v.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, q.offset],
    ),
    pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM viewings v WHERE ${whereSql}`,
      params,
    ),
  ]);
  return {
    items: rows.rows.map((r) => ({
      id: r.id,
      leadId: r.lead_id,
      leadName: r.lead_name,
      listingId: r.listing_id,
      listingTitle: r.listing_title,
      scheduledAt: r.scheduled_at,
      status: r.status,
      noShowRisk: r.no_show_risk,
      createdAt: r.created_at,
    })),
    total: Number(count.rows[0]!.total),
  };
}

export async function getViewing(
  tenantId: string,
  id: string,
): Promise<ViewingRow | null> {
  const res = await pool.query<ViewingRow>(
    `SELECT ${VIEWING_COLUMNS} FROM viewings WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId],
  );
  return res.rows[0] ?? null;
}

// Duplicate guard for AI-proposed bookings: same lead, same time, not
// cancelled means the viewing already exists.
export async function findViewingByLeadAndTime(
  tenantId: string,
  leadId: string,
  scheduledAt: Date,
): Promise<ViewingRow | null> {
  const res = await pool.query<ViewingRow>(
    `SELECT ${VIEWING_COLUMNS} FROM viewings
     WHERE tenant_id = $1 AND lead_id = $2 AND scheduled_at = $3
       AND status <> 'cancelled'
     ORDER BY created_at
     LIMIT 1`,
    [tenantId, leadId, scheduledAt],
  );
  return res.rows[0] ?? null;
}

export interface CreateViewingInput {
  tenantId: string;
  leadId: string;
  listingId: string;
  agentId: string | null;
  scheduledAt: Date;
  noShowRisk: number | null;
  channel: "whatsapp" | "email";
}

// Creates the viewing, its follow-up sequence, and enqueues the jobs.
// Sequence: reminder 24h before (skipped if already past), reminder 2h
// before, follow-up the day after. Rows are the source of truth; BullMQ
// jobs are just the fast path (worker polling is the backstop).
export async function createViewingWithFollowUps(
  input: CreateViewingInput,
): Promise<ViewingRow> {
  const res = await pool.query<ViewingRow>(
    `INSERT INTO viewings
       (tenant_id, listing_id, lead_id, agent_id, scheduled_at, no_show_risk)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${VIEWING_COLUMNS}`,
    [
      input.tenantId,
      input.listingId,
      input.leadId,
      input.agentId,
      input.scheduledAt,
      input.noShowRisk,
    ],
  );
  const viewing = res.rows[0]!;

  const at = input.scheduledAt.getTime();
  const hour = 60 * 60 * 1000;
  const steps: { step: string; when: Date }[] = [];
  const reminder24 = new Date(at - 24 * hour);
  if (reminder24.getTime() > Date.now()) {
    steps.push({ step: "reminder_24h", when: reminder24 });
  }
  steps.push({ step: "reminder_2h", when: new Date(at - 2 * hour) });
  steps.push({ step: "followup_next_day", when: new Date(at + 24 * hour) });

  for (const { step, when } of steps) {
    const fu = await pool.query<{ id: string }>(
      `INSERT INTO follow_ups
         (tenant_id, lead_id, viewing_id, channel, step, scheduled_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [input.tenantId, input.leadId, viewing.id, input.channel, step, when],
    );
    await enqueueFollowUp(fu.rows[0]!.id, when);
  }
  return viewing;
}

export async function updateViewingStatus(
  tenantId: string,
  id: string,
  status: ViewingStatus,
): Promise<ViewingRow | null> {
  const res = await pool.query<ViewingRow>(
    `UPDATE viewings SET status = $1, updated_at = now()
     WHERE id = $2 AND tenant_id = $3
     RETURNING ${VIEWING_COLUMNS}`,
    [status, id, tenantId],
  );
  const viewing = res.rows[0] ?? null;
  if (viewing && status === "cancelled") {
    await pool.query(
      `UPDATE follow_ups SET status = 'cancelled'
       WHERE viewing_id = $1 AND tenant_id = $2 AND status = 'pending'`,
      [id, tenantId],
    );
  }
  return viewing;
}

export async function listFollowUps(tenantId: string, q: ListFollowUpsQuery) {
  const where = ["f.tenant_id = $1"];
  const params: unknown[] = [tenantId];
  if (q.status) {
    params.push(q.status);
    where.push(`f.status = $${params.length}`);
  }
  const whereSql = where.join(" AND ");
  const [rows, count] = await Promise.all([
    pool.query<{
      id: string;
      lead_id: string;
      lead_name: string | null;
      channel: string;
      step: string;
      scheduled_at: Date;
      sent_at: Date | null;
      status: string;
      note: string | null;
    }>(
      `SELECT f.id, f.lead_id, COALESCE(l.name, l.phone, l.email) AS lead_name, f.channel, f.step,
              f.scheduled_at, f.sent_at, f.status, f.note
       FROM follow_ups f
       JOIN leads l ON l.id = f.lead_id
       WHERE ${whereSql}
       ORDER BY f.scheduled_at ASC, f.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, q.offset],
    ),
    pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM follow_ups f WHERE ${whereSql}`,
      params,
    ),
  ]);
  return {
    items: rows.rows.map((r) => ({
      id: r.id,
      leadId: r.lead_id,
      leadName: r.lead_name,
      channel: r.channel,
      step: r.step,
      scheduledAt: r.scheduled_at,
      sentAt: r.sent_at,
      status: r.status,
      note: r.note,
    })),
    total: Number(count.rows[0]!.total),
  };
}

// Worker polling backstop: pending follow-ups that are due, across tenants.
export async function dueFollowUps(limit: number) {
  const res = await pool.query<{
    id: string;
    tenant_id: string;
    lead_id: string;
    lead_name: string | null;
    lead_phone: string | null;
    channel: string;
    step: string;
    viewing_id: string | null;
    whatsapp_phone_number_id: string | null;
    listing_title: string | null;
    viewing_at: string | null;
  }>(
    `SELECT f.id, f.tenant_id, f.lead_id, COALESCE(l.name, l.phone, l.email) AS lead_name,
            l.phone AS lead_phone, f.channel, f.step, f.viewing_id,
            t.whatsapp_phone_number_id,
            li.title AS listing_title, v.scheduled_at AS viewing_at
     FROM follow_ups f
     JOIN leads l ON l.id = f.lead_id
     JOIN tenants t ON t.id = f.tenant_id
     LEFT JOIN viewings v ON v.id = f.viewing_id
     LEFT JOIN listings li ON li.id = v.listing_id
     WHERE f.status = 'pending' AND f.scheduled_at <= now()
     ORDER BY f.scheduled_at ASC, f.id
     LIMIT $1`,
    [limit],
  );
  return res.rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    leadId: r.lead_id,
    leadName: r.lead_name,
    leadPhone: r.lead_phone,
    channel: r.channel,
    step: r.step,
    viewingId: r.viewing_id,
    whatsappPhoneNumberId: r.whatsapp_phone_number_id,
    listingTitle: r.listing_title,
    viewingAt: r.viewing_at,
  }));
}

export async function markFollowUp(
  id: string,
  status: "sent" | "failed",
  note: string | undefined,
): Promise<boolean> {
  const res = await pool.query(
    `UPDATE follow_ups
     SET status = $1,
         sent_at = CASE WHEN $1 = 'sent' THEN now() ELSE sent_at END,
         note = COALESCE($2, note)
     WHERE id = $3`,
    [status, note ?? null, id],
  );
  return (res.rowCount ?? 0) > 0;
}
