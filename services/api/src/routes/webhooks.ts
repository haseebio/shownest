import { createHmac, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { qualify } from "../ai/client.js";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import {
  addMessage,
  createConversation,
  createLead,
  findConversationBySession,
  findLeadByPhone,
  findTenantByWhatsappPhoneNumberId,
  linkConversationLead,
  recentMessages,
  setLeadProgress,
  upsertLeadForConversation,
  upsertQualification,
  type ConversationRow,
  type LeadRow,
} from "../leads/repo.js";
import { archiveConversation, recordActivity } from "../mongo/activity.js";
import { emitToTenant } from "../realtime/socket.js";
import { maybeBookViewing } from "../viewings/booking.js";
import { wrap } from "./helpers.js";

// WhatsApp Cloud API webhook (Meta). GET is Meta's verification handshake;
// POST receives buyer messages. Rules from the architecture: verify the
// signature, dedupe every inbound message (Meta can deliver twice), never
// lose the lead — AI failure falls back to a human inbox flag. Always 200
// to Meta after processing (except bad signature) so it does not retry-loop.
export const webhooksRouter = Router();

const FALLBACK_REPLY =
  "Thanks for your message — an agent will reply to you shortly. " +
  "So we can reach you, could you share your name and phone number?";
const TEXT_ONLY_REPLY =
  "Thanks! I can only read text messages for now — could you type your message?";
const STOP_REPLY =
  "You have been unsubscribed and will not receive further messages from us. Thank you.";

webhooksRouter.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    config.WHATSAPP_VERIFY_TOKEN &&
    token === config.WHATSAPP_VERIFY_TOKEN &&
    typeof challenge === "string"
  ) {
    res.status(200).type("text/plain").send(challenge);
    return;
  }
  res.status(403).json({ error: "forbidden", message: "Verification failed" });
});

const messageSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  type: z.string().min(1),
  text: z.object({ body: z.string() }).optional(),
});
const valueSchema = z.object({
  metadata: z.object({ phone_number_id: z.string().optional() }).optional(),
  contacts: z
    .array(
      z.object({
        wa_id: z.string().optional(),
        profile: z.object({ name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  messages: z.array(messageSchema).optional(),
});
const payloadSchema = z.object({
  entry: z
    .array(
      z.object({
        changes: z
          .array(z.object({ value: valueSchema.optional() }))
          .optional(),
      }),
    )
    .optional(),
});
type InboundMessage = z.infer<typeof messageSchema>;

function signatureValid(raw: Buffer, header: string | undefined): boolean {
  if (!config.WHATSAPP_APP_SECRET) return true;
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", config.WHATSAPP_APP_SECRET)
    .update(raw)
    .digest();
  const provided = Buffer.from(header.slice("sha256=".length), "hex");
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

async function sendWhatsApp(
  phoneNumberId: string,
  to: string,
  text: string,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.WHATSAPP_TOKEN}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: text },
        }),
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      throw new Error(`Graph API responded ${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

// Store the outbound reply, then send it if a token is configured. Without
// a token the reply is queued with an explicit system note — never faked.
async function deliverReply(input: {
  conversation: ConversationRow;
  phoneNumberId: string;
  to: string;
  text: string;
}): Promise<void> {
  await addMessage(input.conversation.id, "ai", input.text);
  if (!config.WHATSAPP_TOKEN) {
    await addMessage(
      input.conversation.id,
      "system",
      "queued: WhatsApp token not configured",
    );
    return;
  }
  try {
    await sendWhatsApp(input.phoneNumberId, input.to, input.text);
  } catch (err) {
    console.error("WhatsApp send failed:", err);
    await addMessage(
      input.conversation.id,
      "system",
      `WhatsApp send failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function archive(
  tenantId: string,
  lead: LeadRow,
  conversation: ConversationRow,
): Promise<void> {
  const messages = await recentMessages(conversation.id, 100);
  archiveConversation({
    tenantId,
    leadId: lead.id,
    channel: "whatsapp",
    messages: messages.map((m) => ({
      role: m.role,
      text: m.text,
      createdAt: m.created_at,
    })),
  });
}

async function processMessage(input: {
  tenant: { id: string; name: string };
  phoneNumberId: string;
  message: InboundMessage;
  contactName: string | null;
}): Promise<void> {
  const { tenant, phoneNumberId, message } = input;
  const phone = message.from;

  // Idempotency: first delivery wins, duplicates are a no-op.
  const dedupe = await pool.query(
    `INSERT INTO inbound_events (provider, external_id)
     VALUES ('whatsapp', $1)
     ON CONFLICT (provider, external_id) DO NOTHING
     RETURNING id`,
    [message.id],
  );
  if (dedupe.rows.length === 0) return;

  let lead = await findLeadByPhone(tenant.id, phone);
  const isNewLead = lead === null;
  if (!lead) {
    lead = await createLead(tenant.id, {
      name: input.contactName,
      phone,
      source: "whatsapp",
    });
  }

  const sessionId = `${tenant.id}:${phone}`;
  let conversation = await findConversationBySession(tenant.id, sessionId);
  if (!conversation) {
    conversation = await createConversation(tenant.id, sessionId, "whatsapp");
  }
  await linkConversationLead(conversation.id, lead.id);
  conversation = { ...conversation, lead_id: lead.id };

  const consent = isNewLead
    ? `By continuing you agree ${tenant.name} may message you about properties. Reply STOP to opt out.\n\n`
    : "";
  const announce = (messageId: string, role: string, text: string) => {
    emitToTenant(tenant.id, "message.received", {
      id: messageId,
      conversationId: conversation!.id,
      leadId: lead!.id,
      channel: "whatsapp",
      role,
      text,
    });
    recordActivity({
      tenantId: tenant.id,
      actor: "buyer",
      action: "message.received",
      entity: "message",
      entityId: messageId,
    });
  };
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

  const isText = message.type === "text" && message.text?.body !== undefined;
  const body = isText ? message.text!.body.trim() : "";

  // Opted out earlier: store only, no AI replies.
  if (lead.status === "lost") {
    const stored = await addMessage(
      conversation.id,
      "buyer",
      isText ? body : `[${message.type} message]`,
    );
    announce(stored.id, "buyer", stored.text);
    await archive(tenant.id, lead, conversation);
    return;
  }

  if (isText && body.toUpperCase() === "STOP") {
    const stored = await addMessage(conversation.id, "buyer", body);
    announce(stored.id, "buyer", body);
    await pool.query(
      `UPDATE leads SET status = 'lost', needs_human = false, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [lead.id, tenant.id],
    );
    emitToTenant(tenant.id, "lead.updated", {
      id: lead.id,
      status: "lost",
      source: lead.source,
      needsHuman: false,
    });
    await deliverReply({
      conversation,
      phoneNumberId,
      to: phone,
      text: STOP_REPLY,
    });
    await archive(tenant.id, lead, conversation);
    return;
  }

  if (!isText) {
    await addMessage(
      conversation.id,
      "system",
      `Received unsupported message type: ${message.type}`,
    );
    await deliverReply({
      conversation,
      phoneNumberId,
      to: phone,
      text: consent + TEXT_ONLY_REPLY,
    });
    await archive(tenant.id, lead, conversation);
    return;
  }

  const stored = await addMessage(conversation.id, "buyer", body);
  announce(stored.id, "buyer", body);
  const history = await recentMessages(conversation.id, 20);

  let reply: string;
  try {
    const result = await qualify({
      tenantId: tenant.id,
      channel: "whatsapp",
      conversation: history
        .filter((m) => m.role === "buyer" || m.role === "ai")
        .map((m) => ({ role: m.role, text: m.text })),
      contact: { name: lead.name, phone: lead.phone, email: lead.email },
    });
    reply = result.reply;
    // Store contact details the buyer gave in chat (name/email; phone is
    // already the WhatsApp number). Missing values never erase.
    await upsertLeadForConversation(
      tenant.id,
      conversation,
      {
        name: result.contact.name ?? undefined,
        email: result.contact.email ?? undefined,
      },
      "whatsapp",
    );
    await upsertQualification(
      tenant.id,
      lead.id,
      result.qualification,
      result.score,
      result.matchedListingIds[0] ?? null,
    );
    await setLeadProgress(
      tenant.id,
      lead.id,
      result.qualification.complete,
      false,
    );
    const booked = await maybeBookViewing({
      tenantId: tenant.id,
      lead,
      proposedViewing: result.proposedViewing,
      matchedListingIds: result.matchedListingIds,
      channel: "whatsapp",
      score: result.score,
      timeline: result.qualification.timeline,
    });
    if (booked) reply = `${reply}\n\n${booked.confirmation}`;
  } catch (err) {
    console.error(
      "WhatsApp qualify failed, using fallback reply:",
      err instanceof Error ? err.message : err,
    );
    reply = FALLBACK_REPLY;
    await setLeadProgress(tenant.id, lead.id, false, true);
  }

  await deliverReply({
    conversation,
    phoneNumberId,
    to: phone,
    text: consent + reply,
  });
  await archive(tenant.id, lead, conversation);
}

webhooksRouter.post(
  "/whatsapp",
  wrap(async (req, res) => {
    const raw: Buffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body ?? {}));
    if (!signatureValid(raw, req.headers["x-hub-signature-256"] as string)) {
      res
        .status(401)
        .json({ error: "invalid_signature", message: "Invalid signature" });
      return;
    }

    let payload: z.infer<typeof payloadSchema>;
    try {
      payload = payloadSchema.parse(JSON.parse(raw.toString("utf8")));
    } catch (err) {
      console.error("WhatsApp webhook payload unparsable, ignoring:", err);
      res.status(200).json({ ok: true });
      return;
    }

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const phoneNumberId = value?.metadata?.phone_number_id;
        const messages = value?.messages ?? [];
        if (!phoneNumberId || messages.length === 0) continue;
        const tenant = await findTenantByWhatsappPhoneNumberId(
          phoneNumberId,
        ).catch((err: unknown) => {
          console.error("WhatsApp tenant lookup failed:", err);
          return null;
        });
        if (!tenant) {
          console.log(
            `WhatsApp webhook for unknown phone_number_id ${phoneNumberId}, ignoring`,
          );
          continue;
        }
        const names = new Map(
          (value?.contacts ?? []).map((c) => [
            c.wa_id ?? "",
            c.profile?.name ?? null,
          ]),
        );
        for (const message of messages) {
          try {
            await processMessage({
              tenant,
              phoneNumberId,
              message,
              contactName: names.get(message.from) ?? null,
            });
          } catch (err) {
            // Logged, not 500-looped: Meta retries would duplicate work.
            console.error("WhatsApp message processing failed:", err);
          }
        }
      }
    }
    res.status(200).json({ ok: true });
  }),
);
