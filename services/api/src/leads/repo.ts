import type { Qualification } from "../ai/client.js";
import { pool } from "../db/pool.js";
import type { LeadStatus, ListLeadsQuery } from "./schema.js";

// Leads, qualifications, conversations, messages. Every query is scoped to
// tenant_id (public chat resolves the tenant from the subdomain first).
// Never add a query without it.

export interface LeadRow {
  id: string;
  tenant_id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  source: string;
  status: LeadStatus;
  needs_human: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface QualificationRow {
  id: string;
  lead_id: string;
  tenant_id: string;
  listing_id: string | null;
  intent: string | null;
  budget_min_aed: number | null;
  budget_max_aed: number | null;
  timeline: string | null;
  area: string | null;
  beds_needed: number | null;
  score: number | null;
  status: string;
  created_at: Date;
  updated_at: Date;
}

export interface ConversationRow {
  id: string;
  tenant_id: string;
  lead_id: string | null;
  channel: string;
  session_id: string;
  created_at: Date;
  updated_at: Date;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  text: string;
  created_at: Date;
}

const LEAD_COLUMNS =
  "id, tenant_id, name, phone, email, source, status, needs_human, created_at, updated_at";
const QUAL_COLUMNS =
  "id, lead_id, tenant_id, listing_id, intent, budget_min_aed, budget_max_aed, timeline, area, beds_needed, score, status, created_at, updated_at";
const CONV_COLUMNS =
  "id, tenant_id, lead_id, channel, session_id, created_at, updated_at";

export function toLead(r: LeadRow) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    source: r.source,
    status: r.status,
    needsHuman: r.needs_human,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toQualification(r: QualificationRow) {
  return {
    id: r.id,
    leadId: r.lead_id,
    tenantId: r.tenant_id,
    listingId: r.listing_id,
    intent: r.intent,
    budgetMinAed: r.budget_min_aed,
    budgetMaxAed: r.budget_max_aed,
    timeline: r.timeline,
    area: r.area,
    bedsNeeded: r.beds_needed,
    score: r.score,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function findTenantBySubdomain(
  subdomain: string,
): Promise<{ id: string; name: string; subdomain: string } | null> {
  const res = await pool.query<{
    id: string;
    name: string;
    subdomain: string;
  }>("SELECT id, name, subdomain FROM tenants WHERE subdomain = $1", [
    subdomain,
  ]);
  return res.rows[0] ?? null;
}

export async function findConversationBySession(
  tenantId: string,
  sessionId: string,
): Promise<ConversationRow | null> {
  const res = await pool.query<ConversationRow>(
    `SELECT ${CONV_COLUMNS} FROM conversations
     WHERE session_id = $1 AND tenant_id = $2`,
    [sessionId, tenantId],
  );
  return res.rows[0] ?? null;
}

export async function createConversation(
  tenantId: string,
  sessionId: string,
  channel: string,
): Promise<ConversationRow> {
  const res = await pool.query<ConversationRow>(
    `INSERT INTO conversations (tenant_id, channel, session_id)
     VALUES ($1, $2, $3) RETURNING ${CONV_COLUMNS}`,
    [tenantId, channel, sessionId],
  );
  return res.rows[0]!;
}

export async function addMessage(
  conversationId: string,
  role: string,
  text: string,
): Promise<MessageRow> {
  const res = await pool.query<MessageRow>(
    `INSERT INTO messages (conversation_id, role, text)
     VALUES ($1, $2, $3)
     RETURNING id, conversation_id, role, text, created_at`,
    [conversationId, role, text],
  );
  await pool.query(
    "UPDATE conversations SET updated_at = now() WHERE id = $1",
    [conversationId],
  );
  return res.rows[0]!;
}

// Last N messages in chronological order (what the ai-service sees).
export async function recentMessages(
  conversationId: string,
  limit: number,
): Promise<MessageRow[]> {
  const res = await pool.query<MessageRow>(
    `SELECT id, conversation_id, role, text, created_at FROM messages
     WHERE conversation_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [conversationId, limit],
  );
  return res.rows.reverse();
}

export async function getLead(
  tenantId: string,
  id: string,
): Promise<LeadRow | null> {
  const res = await pool.query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM leads WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId],
  );
  return res.rows[0] ?? null;
}

export interface ContactInput {
  name?: string;
  phone?: string;
  email?: string;
}

// Create the lead for a conversation, or refresh contact details on the
// existing one. Provided values overwrite; missing values never erase.
export async function upsertLeadForConversation(
  tenantId: string,
  conversation: ConversationRow,
  contact: ContactInput,
  source: string,
): Promise<LeadRow> {
  if (conversation.lead_id) {
    const res = await pool.query<LeadRow>(
      `UPDATE leads SET
         name = COALESCE($1, name),
         phone = COALESCE($2, phone),
         email = COALESCE($3, email),
         updated_at = now()
       WHERE id = $4 AND tenant_id = $5
       RETURNING ${LEAD_COLUMNS}`,
      [
        contact.name ?? null,
        contact.phone ?? null,
        contact.email ?? null,
        conversation.lead_id,
        tenantId,
      ],
    );
    if (res.rows[0]) return res.rows[0];
    // Lead was deleted under the conversation: fall through and recreate.
  }
  const created = await pool.query<LeadRow>(
    `INSERT INTO leads (tenant_id, name, phone, email, source)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${LEAD_COLUMNS}`,
    [
      tenantId,
      contact.name ?? null,
      contact.phone ?? null,
      contact.email ?? null,
      source,
    ],
  );
  const lead = created.rows[0]!;
  await pool.query(
    "UPDATE conversations SET lead_id = $1, updated_at = now() WHERE id = $2",
    [lead.id, conversation.id],
  );
  return lead;
}

// Lead status follows qualification progress, but never downgrades a lead
// an agent already moved to booked/lost.
export async function setLeadProgress(
  tenantId: string,
  leadId: string,
  complete: boolean,
  needsHuman: boolean,
): Promise<void> {
  await pool.query(
    `UPDATE leads SET
       status = CASE
         WHEN $1 AND status IN ('new', 'qualifying') THEN 'qualified'
         WHEN NOT $1 AND status = 'new' THEN 'qualifying'
         ELSE status
       END,
       needs_human = needs_human OR $2,
       updated_at = now()
     WHERE id = $3 AND tenant_id = $4`,
    [complete, needsHuman, leadId, tenantId],
  );
}

export async function latestQualification(
  tenantId: string,
  leadId: string,
): Promise<QualificationRow | null> {
  const res = await pool.query<QualificationRow>(
    `SELECT ${QUAL_COLUMNS} FROM qualifications
     WHERE lead_id = $1 AND tenant_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [leadId, tenantId],
  );
  return res.rows[0] ?? null;
}

// One live qualification per lead: update the latest row while it is
// in_progress, otherwise start a new one.
export async function upsertQualification(
  tenantId: string,
  leadId: string,
  q: Qualification,
  score: number | null,
  listingId: string | null,
): Promise<QualificationRow> {
  const status = q.complete ? "complete" : "in_progress";
  const existing = await latestQualification(tenantId, leadId);
  if (existing && existing.status === "in_progress") {
    const res = await pool.query<QualificationRow>(
      `UPDATE qualifications SET
         listing_id = COALESCE($1, listing_id),
         intent = COALESCE($2, intent),
         budget_min_aed = COALESCE($3, budget_min_aed),
         budget_max_aed = COALESCE($4, budget_max_aed),
         timeline = COALESCE($5, timeline),
         area = COALESCE($6, area),
         beds_needed = COALESCE($7, beds_needed),
         score = COALESCE($8, score),
         status = $9,
         updated_at = now()
       WHERE id = $10 AND tenant_id = $11
       RETURNING ${QUAL_COLUMNS}`,
      [
        listingId,
        q.intent,
        q.budgetMinAed,
        q.budgetMaxAed,
        q.timeline,
        q.area,
        q.bedsNeeded,
        score,
        status,
        existing.id,
        tenantId,
      ],
    );
    return res.rows[0]!;
  }
  const res = await pool.query<QualificationRow>(
    `INSERT INTO qualifications
       (lead_id, tenant_id, listing_id, intent, budget_min_aed,
        budget_max_aed, timeline, area, beds_needed, score, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING ${QUAL_COLUMNS}`,
    [
      leadId,
      tenantId,
      listingId,
      q.intent,
      q.budgetMinAed,
      q.budgetMaxAed,
      q.timeline,
      q.area,
      q.bedsNeeded,
      score,
      status,
    ],
  );
  return res.rows[0]!;
}

export async function listLeads(tenantId: string, q: ListLeadsQuery) {
  const where = ["l.tenant_id = $1"];
  const params: unknown[] = [tenantId];
  const add = (clause: string, value: unknown) => {
    params.push(value);
    where.push(clause.replace("?", `$${params.length}`));
  };
  if (q.status) add("l.status = ?", q.status);
  if (q.source) add("l.source = ?", q.source);
  const whereSql = where.join(" AND ");

  const [rows, count] = await Promise.all([
    pool.query<
      LeadRow & {
        qualification_score: number | null;
        qualification_status: string | null;
      }
    >(
      `SELECT l.id, l.tenant_id, l.name, l.phone, l.email, l.source,
              l.status, l.needs_human, l.created_at, l.updated_at,
              qual.score AS qualification_score,
              qual.status AS qualification_status
       FROM leads l
       LEFT JOIN LATERAL (
         SELECT score, status FROM qualifications
         WHERE lead_id = l.id
         ORDER BY created_at DESC, id DESC
         LIMIT 1
       ) qual ON true
       WHERE ${whereSql}
       ORDER BY l.created_at DESC, l.id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, q.offset],
    ),
    pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM leads l WHERE ${whereSql}`,
      params,
    ),
  ]);
  return {
    items: rows.rows.map((r) => ({
      ...toLead(r),
      score: r.qualification_score,
      qualificationStatus: r.qualification_status,
    })),
    total: Number(count.rows[0]!.total),
  };
}

export async function updateLead(
  tenantId: string,
  id: string,
  patch: { status?: LeadStatus; needsHuman?: boolean },
): Promise<LeadRow | null> {
  const res = await pool.query<LeadRow>(
    `UPDATE leads
     SET status = COALESCE($1, status),
         needs_human = COALESCE($2, needs_human),
         updated_at = now()
     WHERE id = $3 AND tenant_id = $4
     RETURNING ${LEAD_COLUMNS}`,
    [patch.status ?? null, patch.needsHuman ?? null, id, tenantId],
  );
  return res.rows[0] ?? null;
}

// Transcript for a lead: messages across its conversations, chronological.
export async function leadTranscript(
  tenantId: string,
  leadId: string,
): Promise<MessageRow[]> {
  const res = await pool.query<MessageRow>(
    `SELECT m.id, m.conversation_id, m.role, m.text, m.created_at
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE c.lead_id = $1 AND c.tenant_id = $2
     ORDER BY m.created_at, m.id`,
    [leadId, tenantId],
  );
  return res.rows;
}

// Phase 3: WhatsApp routing + lead lookup by buyer phone within a tenant.
export async function findTenantByWhatsappPhoneNumberId(
  phoneNumberId: string,
): Promise<{ id: string; name: string; subdomain: string | null } | null> {
  const res = await pool.query<{
    id: string;
    name: string;
    subdomain: string | null;
  }>(
    "SELECT id, name, subdomain FROM tenants WHERE whatsapp_phone_number_id = $1",
    [phoneNumberId],
  );
  return res.rows[0] ?? null;
}

export async function findLeadByPhone(
  tenantId: string,
  phone: string,
): Promise<LeadRow | null> {
  const res = await pool.query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM leads
     WHERE tenant_id = $1 AND phone = $2
     ORDER BY created_at
     LIMIT 1`,
    [tenantId, phone],
  );
  return res.rows[0] ?? null;
}

export async function createLead(
  tenantId: string,
  input: { name: string | null; phone: string | null; source: string },
): Promise<LeadRow> {
  const res = await pool.query<LeadRow>(
    `INSERT INTO leads (tenant_id, name, phone, source)
     VALUES ($1, $2, $3, $4) RETURNING ${LEAD_COLUMNS}`,
    [tenantId, input.name, input.phone, input.source],
  );
  return res.rows[0]!;
}

export async function linkConversationLead(
  conversationId: string,
  leadId: string,
): Promise<void> {
  await pool.query(
    "UPDATE conversations SET lead_id = $1, updated_at = now() WHERE id = $2 AND lead_id IS NULL",
    [leadId, conversationId],
  );
}
