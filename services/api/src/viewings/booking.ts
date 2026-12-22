import { noShowRisk, type ProposedViewing } from "../ai/client.js";
import { pool } from "../db/pool.js";
import type { LeadRow } from "../leads/repo.js";
import { recordAudit } from "../audit/log.js";
import { recordActivity } from "../mongo/activity.js";
import { emitToTenant } from "../realtime/socket.js";
import {
  createViewingWithFollowUps,
  findViewingByLeadAndTime,
  toViewing,
  type ViewingRow,
} from "./repo.js";

// Shared booking path for public chat, WhatsApp, and dashboard creates.
// A viewing needs a real listing in the tenant: the AI's proposal is
// re-checked, then the latest matched listing, else no booking and the
// lead is flagged for a human (never book against a guessed property).

export async function listingInTenant(
  tenantId: string,
  listingId: string,
): Promise<boolean> {
  const res = await pool.query(
    "SELECT 1 FROM listings WHERE id = $1 AND tenant_id = $2",
    [listingId, tenantId],
  );
  return res.rows.length > 0;
}

export async function markLeadBooked(
  tenantId: string,
  leadId: string,
): Promise<void> {
  await pool.query(
    `UPDATE leads SET status = 'booked', updated_at = now()
     WHERE id = $1 AND tenant_id = $2 AND status <> 'lost'`,
    [leadId, tenantId],
  );
}

export function viewingSummary(v: ViewingRow) {
  return {
    id: v.id,
    leadId: v.lead_id,
    listingId: v.listing_id,
    scheduledAt: v.scheduled_at,
    status: v.status,
    noShowRisk: v.no_show_risk,
  };
}

export function announceViewing(
  tenantId: string,
  viewing: ViewingRow,
  actor: string,
  created: boolean,
): void {
  emitToTenant(
    tenantId,
    created ? "viewing.created" : "viewing.updated",
    viewingSummary(viewing),
  );
  recordAudit({
    tenantId,
    actorUserId: actor,
    action: created ? "viewing.create" : "viewing.status_change",
    entity: "viewing",
    entityId: viewing.id,
    meta: { status: viewing.status },
  });
  recordActivity({
    tenantId,
    actor,
    action: created ? "viewing.created" : "viewing.updated",
    entity: "viewing",
    entityId: viewing.id,
  });
}

export function confirmationLine(scheduledAt: Date): string {
  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(scheduledAt);
  return `Your viewing is booked for ${when} (Dubai time). We will send you a reminder before it.`;
}

export interface BookingResult {
  viewing: ReturnType<typeof toViewing>;
  confirmation: string;
}

// Returns null when there is no proposal, the time is unusable, the
// viewing already exists (duplicate proposal), or no listing can be
// resolved (lead flagged needs_human in that case).
export async function maybeBookViewing(input: {
  tenantId: string;
  lead: LeadRow;
  proposedViewing: ProposedViewing | null;
  matchedListingIds: string[];
  channel: "whatsapp" | "email";
  score: number | null;
  timeline: string | null;
}): Promise<BookingResult | null> {
  const proposal = input.proposedViewing;
  if (!proposal) return null;
  const scheduledAt = new Date(proposal.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) return null;

  const existing = await findViewingByLeadAndTime(
    input.tenantId,
    input.lead.id,
    scheduledAt,
  );
  if (existing) return null;

  let listingId: string | null = null;
  const candidates = [proposal.listingId, ...input.matchedListingIds].filter(
    (id): id is string => id !== null,
  );
  for (const candidate of candidates) {
    if (await listingInTenant(input.tenantId, candidate)) {
      listingId = candidate;
      break;
    }
  }
  if (!listingId) {
    await pool.query(
      `UPDATE leads SET needs_human = true, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [input.lead.id, input.tenantId],
    );
    return null;
  }

  const leadAgeHours = Math.max(
    0,
    (Date.now() - new Date(input.lead.created_at).getTime()) / 3_600_000,
  );
  const risk = await noShowRisk({
    score: input.score,
    timeline: input.timeline,
    hasContact: Boolean(input.lead.phone || input.lead.email),
    leadAgeHours: Math.round(leadAgeHours * 100) / 100,
  });

  const viewing = await createViewingWithFollowUps({
    tenantId: input.tenantId,
    leadId: input.lead.id,
    listingId,
    agentId: null,
    scheduledAt,
    noShowRisk: risk,
    channel: input.channel,
  });
  await markLeadBooked(input.tenantId, input.lead.id);
  announceViewing(input.tenantId, viewing, "ai", true);
  emitToTenant(input.tenantId, "lead.updated", {
    id: input.lead.id,
    status: "booked",
    source: input.lead.source,
  });
  return {
    viewing: toViewing(viewing),
    confirmation: confirmationLine(scheduledAt),
  };
}
