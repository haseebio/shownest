// Core follow-up processing. Both triggers (a BullMQ job and the polling
// interval) call the same processDue(), which scans the api's due list and
// sends each due follow-up. Scanning instead of fetching one row keeps the
// worker idempotent: once a follow-up is PATCHed sent/failed it disappears
// from the due list, so a duplicate job or an overlapping poll finds nothing
// to re-send. An in-process lock additionally prevents two scans running at
// once inside this process.
//
// Honest sending rules: a follow-up is only marked "sent" after the channel
// provider accepts the message. Missing configuration marks it "failed" with
// a clear note the dashboard can show; nothing is ever faked as sent.
import { renderTemplate } from "./templates.js";

const HTTP_TIMEOUT_MS = 10_000;
const DUE_LIMIT = 100;

async function fetchJson(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { response, body };
}

export function createProcessor({
  config,
  fetchImpl = fetch,
  logger = console,
}) {
  let running = false;

  async function patchResult(followUp, status, note) {
    const { response } = await fetchJson(
      fetchImpl,
      `${config.apiUrl}/internal/follow-ups/${followUp.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-internal-key": config.internalApiKey ?? "",
        },
        body: JSON.stringify(note ? { status, note } : { status }),
      },
    );
    if (!response.ok) {
      throw new Error(
        `PATCH follow-up ${followUp.id} -> HTTP ${response.status}`,
      );
    }
  }

  async function messageBody(followUp) {
    try {
      const { response, body } = await fetchJson(
        fetchImpl,
        `${config.aiServiceUrl}/followup`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            step: followUp.step,
            leadName: followUp.leadName ?? null,
            listingTitle: followUp.listingTitle ?? null,
            viewingAt: followUp.viewingAt ?? null,
          }),
        },
      );
      const text = body?.message ?? body?.text ?? body?.body;
      if (response.ok && typeof text === "string" && text.trim()) {
        return text.trim();
      }
      logger.warn(
        `ai-service /followup unusable (HTTP ${response.status}); using template`,
      );
    } catch (error) {
      logger.warn(
        `ai-service /followup failed (${error.message}); using template`,
      );
    }
    return renderTemplate(followUp.step, followUp);
  }

  async function sendWhatsApp(followUp) {
    const body = await messageBody(followUp);
    const { response, body: result } = await fetchJson(
      fetchImpl,
      `https://graph.facebook.com/v21.0/${followUp.whatsappPhoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.whatsappToken}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: followUp.leadPhone,
          type: "text",
          text: { body },
        }),
      },
    );
    if (!response.ok) {
      const detail = result?.error?.message ?? `HTTP ${response.status}`;
      throw new Error(`WhatsApp send failed: ${detail}`);
    }
  }

  async function processOne(followUp) {
    if (followUp.channel === "email") {
      await patchResult(
        followUp,
        "failed",
        "email provider not configured (Phase 4)",
      );
      return "failed";
    }
    if (followUp.channel !== "whatsapp") {
      await patchResult(
        followUp,
        "failed",
        `unknown channel: ${followUp.channel ?? "missing"}`,
      );
      return "failed";
    }
    if (!config.whatsappToken) {
      await patchResult(followUp, "failed", "WhatsApp token not configured");
      return "failed";
    }
    if (!followUp.whatsappPhoneNumberId || !followUp.leadPhone) {
      await patchResult(
        followUp,
        "failed",
        "missing WhatsApp phone number id or lead phone",
      );
      return "failed";
    }
    try {
      await sendWhatsApp(followUp);
    } catch (error) {
      await patchResult(followUp, "failed", error.message);
      return "failed";
    }
    await patchResult(followUp, "sent");
    return "sent";
  }

  async function processDue() {
    if (running) {
      return { skipped: true, fetched: 0, sent: 0, failed: 0, errors: 0 };
    }
    running = true;
    try {
      const { response, body } = await fetchJson(
        fetchImpl,
        `${config.apiUrl}/internal/follow-ups/due?limit=${DUE_LIMIT}`,
        { headers: { "x-internal-key": config.internalApiKey ?? "" } },
      );
      if (!response.ok) {
        // Transient from the worker's point of view: throw so a BullMQ job
        // retries with backoff; the polling loop catches and logs.
        throw new Error(`GET due follow-ups -> HTTP ${response.status}`);
      }
      const items = Array.isArray(body)
        ? body
        : (body?.items ?? body?.followUps ?? []);
      const summary = {
        skipped: false,
        fetched: items.length,
        sent: 0,
        failed: 0,
        errors: 0,
      };
      for (const followUp of items) {
        try {
          const outcome = await processOne(followUp);
          summary[outcome] += 1;
        } catch (error) {
          summary.errors += 1;
          logger.error(
            `follow-up ${followUp?.id ?? "?"} processing error: ${error.message}`,
          );
        }
      }
      if (summary.fetched > 0) {
        logger.log(
          `follow-ups processed: ${summary.sent} sent, ${summary.failed} failed, ` +
            `${summary.errors} errors (of ${summary.fetched} due)`,
        );
      }
      return summary;
    } finally {
      running = false;
    }
  }

  return { processDue };
}
