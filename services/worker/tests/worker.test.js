import assert from "node:assert/strict";
import test from "node:test";
import { createProcessor } from "../lib/process-due.js";
import { createHealthServer } from "../lib/server.js";
import { renderTemplate } from "../lib/templates.js";

const silent = { log() {}, warn() {}, error() {} };

const baseConfig = {
  apiUrl: "http://api.test",
  internalApiKey: "test-key",
  aiServiceUrl: "http://ai.test",
  whatsappToken: "wa-token",
};

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

// Records every call; routes by URL substring. Unrouted calls throw, which
// also proves no unexpected network traffic happens.
function mockFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    for (const [match, handler] of routes) {
      if (url.includes(match)) return handler(url, options);
    }
    throw new Error(`unrouted fetch: ${url}`);
  };
  return { calls, fetchImpl };
}

const dueFollowUp = {
  id: "fu-1",
  channel: "whatsapp",
  step: "reminder_24h",
  leadName: "Sara",
  leadPhone: "971500000000",
  whatsappPhoneNumberId: "123456",
  listingTitle: "Marina 2BR",
  viewingAt: "2026-12-13T06:00:00.000Z",
};

test("templates: each step renders name, listing, and opt-out where required", () => {
  const ctx = {
    leadName: "Sara",
    listingTitle: "Marina 2BR",
    viewingAt: "2026-12-13T06:00:00.000Z",
  };
  const r24 = renderTemplate("reminder_24h", ctx);
  assert.match(r24, /Hi Sara/);
  assert.match(r24, /Marina 2BR/);
  assert.match(r24, /tomorrow/);
  assert.match(r24, /Dubai time/);

  const r2 = renderTemplate("reminder_2h", ctx);
  assert.match(r2, /2 hours/);

  const next = renderTemplate("followup_next_day", ctx);
  assert.match(next, /STOP to opt out/);

  const anon = renderTemplate("reminder_24h", {});
  assert.match(anon, /Hi there/);
  assert.doesNotMatch(anon, /undefined/);
});

test("processDue: sends via WhatsApp with ai-service text, PATCHes sent", async () => {
  const { calls, fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      () => jsonResponse(200, { items: [dueFollowUp] }),
    ],
    [
      "ai.test/followup",
      () => jsonResponse(200, { message: "AI-written reminder" }),
    ],
    [
      "graph.facebook.com",
      () => jsonResponse(200, { messages: [{ id: "wamid.1" }] }),
    ],
    ["/internal/follow-ups/fu-1", () => jsonResponse(200, {})],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  const summary = await processDue();
  assert.deepEqual(summary, {
    skipped: false,
    fetched: 1,
    sent: 1,
    failed: 0,
    errors: 0,
  });

  const dueCall = calls.find((c) => c.url.includes("/due"));
  assert.equal(dueCall.options.headers["x-internal-key"], "test-key");

  const graphCall = calls.find((c) => c.url.includes("graph.facebook.com"));
  assert.match(graphCall.url, /v21\.0\/123456\/messages/);
  assert.equal(graphCall.options.headers.authorization, "Bearer wa-token");
  const sentBody = JSON.parse(graphCall.options.body);
  assert.equal(sentBody.to, "971500000000");
  assert.equal(sentBody.text.body, "AI-written reminder");

  const patch = calls.find((c) => c.options.method === "PATCH");
  assert.deepEqual(JSON.parse(patch.options.body), { status: "sent" });
});

test("processDue: no WhatsApp token -> PATCH failed with note, nothing sent", async () => {
  const { calls, fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      () => jsonResponse(200, { items: [dueFollowUp] }),
    ],
    ["/internal/follow-ups/fu-1", () => jsonResponse(200, {})],
  ]);
  const { processDue } = createProcessor({
    config: { ...baseConfig, whatsappToken: "" },
    fetchImpl,
    logger: silent,
  });
  const summary = await processDue();
  assert.equal(summary.failed, 1);
  assert.equal(summary.sent, 0);
  assert.ok(!calls.some((c) => c.url.includes("graph.facebook.com")));
  const patch = calls.find((c) => c.options.method === "PATCH");
  assert.deepEqual(JSON.parse(patch.options.body), {
    status: "failed",
    note: "WhatsApp token not configured",
  });
});

test("processDue: ai-service down -> template fallback is sent", async () => {
  const { calls, fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      () => jsonResponse(200, { items: [dueFollowUp] }),
    ],
    [
      "ai.test/followup",
      () => {
        throw new Error("connect ECONNREFUSED");
      },
    ],
    ["graph.facebook.com", () => jsonResponse(200, {})],
    ["/internal/follow-ups/fu-1", () => jsonResponse(200, {})],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  const summary = await processDue();
  assert.equal(summary.sent, 1);
  const graphCall = calls.find((c) => c.url.includes("graph.facebook.com"));
  const body = JSON.parse(graphCall.options.body).text.body;
  assert.match(body, /Hi Sara, a friendly reminder/);
  assert.match(body, /Marina 2BR/);
});

test("processDue: email channel -> failed with Phase 4 note, never faked", async () => {
  const emailFollowUp = { ...dueFollowUp, id: "fu-2", channel: "email" };
  const { calls, fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      () => jsonResponse(200, { items: [emailFollowUp] }),
    ],
    ["/internal/follow-ups/fu-2", () => jsonResponse(200, {})],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  const summary = await processDue();
  assert.equal(summary.failed, 1);
  const patch = calls.find((c) => c.options.method === "PATCH");
  assert.deepEqual(JSON.parse(patch.options.body), {
    status: "failed",
    note: "email provider not configured (Phase 4)",
  });
});

test("processDue: Graph API rejection -> failed with provider detail", async () => {
  const { calls, fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      () => jsonResponse(200, { items: [dueFollowUp] }),
    ],
    ["ai.test/followup", () => jsonResponse(200, { message: "hi" })],
    [
      "graph.facebook.com",
      () => jsonResponse(400, { error: { message: "Invalid phone number" } }),
    ],
    ["/internal/follow-ups/fu-1", () => jsonResponse(200, {})],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  const summary = await processDue();
  assert.equal(summary.failed, 1);
  const patch = calls.find((c) => c.options.method === "PATCH");
  assert.match(JSON.parse(patch.options.body).note, /Invalid phone number/);
});

test("processDue: due-list failure throws so BullMQ can retry with backoff", async () => {
  const { fetchImpl } = mockFetch([
    ["/internal/follow-ups/due", () => jsonResponse(503, {})],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  await assert.rejects(processDue(), /HTTP 503/);
});

test("processDue: overlapping scan is skipped by the in-process lock", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { fetchImpl } = mockFetch([
    [
      "/internal/follow-ups/due",
      async () => {
        await gate;
        return jsonResponse(200, { items: [] });
      },
    ],
  ]);
  const { processDue } = createProcessor({
    config: baseConfig,
    fetchImpl,
    logger: silent,
  });
  const first = processDue();
  const second = await processDue();
  assert.equal(second.skipped, true);
  release();
  assert.equal((await first).skipped, false);
});

test("health: exact Phase 3 shape", async () => {
  const server = createHealthServer(() => "disconnected");
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "worker",
      phase: 3,
      queue: "disconnected",
      polling: true,
    });
  } finally {
    server.close();
  }
});

// --- Weekly report (Phase 4) ---
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createWeeklyReporter,
  isWeeklyReportTime,
} from "../lib/weekly-report.js";

test("weekly report time: Monday 06:00 Dubai, once per day", () => {
  // 2026-12-14 is a Monday; 02:00 UTC = 06:00 Dubai.
  assert.equal(
    isWeeklyReportTime(new Date("2026-12-14T02:00:00Z"), null),
    true,
  );
  assert.equal(
    isWeeklyReportTime(new Date("2026-12-14T02:00:00Z"), "2026-12-14"),
    false,
  );
  assert.equal(
    isWeeklyReportTime(new Date("2026-12-15T02:00:00Z"), null),
    false,
  );
  assert.equal(
    isWeeklyReportTime(new Date("2026-12-14T01:00:00Z"), null),
    false,
  );
});

test("weekly run saves one PDF per tenant, failures counted", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "shownest-reports-"));
  const fetchImpl = async (url) => {
    if (url.endsWith("/internal/tenants")) {
      return {
        ok: true,
        json: async () => ({
          items: [
            { id: "t1", subdomain: "marina-homes" },
            { id: "t2", subdomain: "broken" },
          ],
        }),
      };
    }
    if (url.includes("tenantId=t1")) {
      return {
        ok: true,
        arrayBuffer: async () =>
          new TextEncoder().encode("%PDF-1.4 fake").buffer,
      };
    }
    return { ok: false, status: 502 };
  };
  const reporter = createWeeklyReporter({
    config: {
      apiUrl: "http://api:4000",
      aiServiceUrl: "http://ai:8000",
      internalApiKey: "k",
      reportsDir: dir,
    },
    fetchImpl,
    logger: { log() {}, error() {} },
  });
  const result = await reporter.runOnce(new Date("2026-12-14T02:00:00Z"));
  assert.equal(result.saved, 1);
  assert.equal(result.failed, 1);
  const files = await readdir(dir);
  assert.deepEqual(files, ["marina-homes-2026-12-14.pdf"]);
});
