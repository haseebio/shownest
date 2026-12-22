import { randomUUID } from "node:crypto";
import { Router } from "express";
import { qualify } from "../ai/client.js";
import { pool } from "../db/pool.js";
import {
  addMessage,
  createConversation,
  findConversationBySession,
  findTenantBySubdomain,
  getLead,
  recentMessages,
  setLeadProgress,
  upsertLeadForConversation,
  upsertQualification,
  type ConversationRow,
} from "../leads/repo.js";
import { publicChatSchema } from "../leads/schema.js";
import { HttpError } from "../middleware/errors.js";
import { publicChatLimiter } from "../middleware/rateLimit.js";
import { archiveConversation, recordActivity } from "../mongo/activity.js";
import { emitToTenant } from "../realtime/socket.js";
import { maybeBookViewing } from "../viewings/booking.js";
import { parse, wrap } from "./helpers.js";

// Public buyer chat: no account, no auth. The tenant is resolved from the
// subdomain in the URL, the conversation continues by sessionId, and the
// ai-service qualifies the buyer. Fallback rule (architecture): if the AI
// is down or unsure, the lead is still saved and flagged for a human —
// never lose the lead.
export const publicRouter = Router();
publicRouter.use(publicChatLimiter);

const FALLBACK_REPLY =
  "Thanks for your message — an agent will reply to you shortly. " +
  "So we can reach you, could you share your name and phone number?";

interface ListingSummary {
  id: string;
  title: string;
  area: string;
  city: string;
  type: string;
  purpose: string;
  priceAed: number;
  beds: number | null;
  baths: number | null;
  status: string;
  photos: string[];
}

// Matched ids come from the ai-service, so they are re-checked against the
// tenant before anything is shown or linked. Order follows the AI ranking.
async function matchedListings(
  tenantId: string,
  ids: string[],
): Promise<ListingSummary[]> {
  if (ids.length === 0) return [];
  const res = await pool.query<{
    id: string;
    title: string;
    area: string;
    city: string;
    type: string;
    purpose: string;
    price_aed: number;
    beds: number | null;
    baths: number | null;
    status: string;
    photos: string[];
  }>(
    `SELECT id, title, area, city, type, purpose, price_aed, beds, baths,
            status, photos
     FROM listings
     WHERE tenant_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  const byId = new Map(res.rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r) => r !== undefined)
    .map((r) => ({
      id: r.id,
      title: r.title,
      area: r.area,
      city: r.city,
      type: r.type,
      purpose: r.purpose,
      priceAed: r.price_aed,
      beds: r.beds,
      baths: r.baths,
      status: r.status,
      photos: r.photos ?? [],
    }));
}

publicRouter.post(
  "/chat/:subdomain",
  wrap(async (req, res) => {
    const input = parse(publicChatSchema, req.body);
    const subdomain = (req.params.subdomain ?? "").toLowerCase();
    const tenant = await findTenantBySubdomain(subdomain);
    if (!tenant) {
      throw new HttpError(404, "tenant_not_found", "Agency not found");
    }

    // Continue the conversation for this session, or start a new one. A
    // session id from another tenant never resolves here (tenant-scoped
    // lookup), so it simply starts fresh under this tenant.
    let conversation: ConversationRow | null = null;
    if (input.sessionId) {
      conversation = await findConversationBySession(
        tenant.id,
        input.sessionId,
      );
    }
    if (!conversation) {
      try {
        conversation = await createConversation(
          tenant.id,
          input.sessionId ?? randomUUID(),
          "web",
        );
      } catch (err) {
        // Session id already exists under another tenant (globally unique):
        // start fresh with a generated id instead of failing the buyer.
        if ((err as { code?: string }).code !== "23505") throw err;
        conversation = await createConversation(tenant.id, randomUUID(), "web");
      }
    }

    const buyerMessage = await addMessage(
      conversation.id,
      "buyer",
      input.message,
    );
    emitToTenant(tenant.id, "message.received", {
      id: buyerMessage.id,
      conversationId: conversation.id,
      leadId: conversation.lead_id,
      channel: "web",
      role: "buyer",
      text: input.message,
    });
    recordActivity({
      tenantId: tenant.id,
      actor: "buyer",
      action: "message.received",
      entity: "message",
      entityId: buyerMessage.id,
    });
    const history = await recentMessages(conversation.id, 20);

    // Contact: what the buyer just gave us, else what the lead already has.
    const existingLead = conversation.lead_id
      ? await getLead(tenant.id, conversation.lead_id)
      : null;
    const contact = {
      name: input.name ?? existingLead?.name ?? null,
      phone: input.phone ?? existingLead?.phone ?? null,
      email: input.email ?? existingLead?.email ?? null,
    };

    let reply: string;
    let askContact = false;
    let matchedAreClosest = false;
    let qualification: unknown = null;
    let matched: ListingSummary[] = [];
    let leadId: string;
    let viewing: unknown = null;
    const isNewLead = !existingLead;
    const announceLead = (lead: {
      id: string;
      status: string;
      source: string;
      needs_human: boolean;
    }) => {
      emitToTenant(tenant.id, isNewLead ? "lead.created" : "lead.updated", {
        id: lead.id,
        status: lead.status,
        source: lead.source,
        needsHuman: lead.needs_human,
      });
      if (isNewLead) {
        recordActivity({
          tenantId: tenant.id,
          actor: "system",
          action: "lead.created",
          entity: "lead",
          entityId: lead.id,
        });
      }
    };

    try {
      const result = await qualify({
        tenantId: tenant.id,
        channel: "web",
        conversation: history
          .filter((m) => m.role === "buyer" || m.role === "ai")
          .map((m) => ({ role: m.role, text: m.text })),
        contact,
      });
      reply = result.reply;
      askContact = result.askContact;
      matchedAreClosest = result.matchedAreClosest;
      matched = await matchedListings(tenant.id, result.matchedListingIds);

      // Contact typed in chat (extracted by ai-service) is stored on the
      // lead; explicit form fields win. Missing values never erase.
      const lead = await upsertLeadForConversation(
        tenant.id,
        conversation,
        {
          name: input.name ?? result.contact.name ?? undefined,
          phone: input.phone ?? result.contact.phone ?? undefined,
          email: input.email ?? result.contact.email ?? undefined,
        },
        "web",
      );
      leadId = lead.id;
      const saved = await upsertQualification(
        tenant.id,
        lead.id,
        result.qualification,
        result.score,
        matched[0]?.id ?? null,
      );
      await setLeadProgress(
        tenant.id,
        lead.id,
        result.qualification.complete,
        false,
      );
      announceLead(lead);
      // Phase 3: buyer agreed a viewing time in chat -> book it, schedule
      // follow-ups, confirm in the reply. No resolvable listing = no
      // booking + needs_human (handled inside maybeBookViewing).
      const booked = await maybeBookViewing({
        tenantId: tenant.id,
        lead,
        proposedViewing: result.proposedViewing,
        matchedListingIds: result.matchedListingIds,
        channel: contact.email ? "email" : "whatsapp",
        score: result.score,
        timeline: result.qualification.timeline,
      });
      if (booked) {
        viewing = booked.viewing;
        reply = `${reply}\n\n${booked.confirmation}`;
      }
      qualification = {
        intent: saved.intent,
        budgetMinAed: saved.budget_min_aed,
        budgetMaxAed: saved.budget_max_aed,
        timeline: saved.timeline,
        area: saved.area,
        bedsNeeded: saved.beds_needed,
        complete: saved.status === "complete",
        score: saved.score,
      };
    } catch (err) {
      // AI timeout/error/invalid reply: save the lead, flag for a human,
      // answer with the fallback. The buyer never sees a failure.
      console.error(
        "Qualify failed, using fallback reply:",
        err instanceof Error ? err.message : err,
      );
      reply = FALLBACK_REPLY;
      const lead = await upsertLeadForConversation(
        tenant.id,
        conversation,
        input,
        "web",
      );
      leadId = lead.id;
      await setLeadProgress(tenant.id, lead.id, false, true);
      announceLead({ ...lead, needs_human: true });
    }

    await addMessage(conversation.id, "ai", reply);
    const transcript = await recentMessages(conversation.id, 100);
    archiveConversation({
      tenantId: tenant.id,
      leadId,
      channel: "web",
      messages: transcript.map((m) => ({
        role: m.role,
        text: m.text,
        createdAt: m.created_at,
      })),
    });

    res.json({
      sessionId: conversation.session_id,
      reply,
      qualification,
      matchedListings: matched,
      matchedAreClosest,
      askContact,
      leadId,
      viewing,
    });
  }),
);
