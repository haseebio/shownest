// Unit tests for the framework-free chat core (the logic behind the Angular
// ChatService), run with Node's built-in test runner + type stripping:
//   npm test
// No Karma/browser needed; the transport is mocked exactly where the
// Angular service plugs in HttpClient.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ChatClient,
  ChatError,
  formatPrice,
  mapChatError,
  resolveConfig,
  sessionStorageKey,
  shouldAskContact,
  type ChatPayload,
  type ChatResponse,
} from "../src/app/chat-core.ts";

const config = resolveConfig({
  apiUrl: "http://localhost:4000/",
  subdomain: "demo",
  agencyName: "Demo Agency",
});

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    map,
  };
}

function okResponse(overrides: Partial<ChatResponse> = {}): ChatResponse {
  return {
    sessionId: "sess-1",
    reply: "Here are matches.",
    qualification: null,
    matchedListings: [],
    leadId: null,
    viewing: null,
    ...overrides,
  };
}

test("resolveConfig applies defaults and trims trailing slash", () => {
  assert.deepEqual(resolveConfig(undefined), {
    apiUrl: "http://localhost:4000",
    subdomain: "demo",
    agencyName: "ShowNest",
  });
  assert.equal(config.apiUrl, "http://localhost:4000");
  assert.equal(
    resolveConfig({ apiUrl: "  ", subdomain: "" }).subdomain,
    "demo",
  );
});

test("send posts to the public chat endpoint and persists the session", async () => {
  const calls: Array<{ url: string; payload: ChatPayload }> = [];
  const storage = memoryStorage();
  const client = new ChatClient(
    config,
    async (url, payload) => {
      calls.push({ url, payload });
      return okResponse();
    },
    storage,
  );

  const first = await client.send("2-bed in JLT");
  assert.equal(first.reply, "Here are matches.");
  assert.equal(calls[0]?.url, "http://localhost:4000/public/chat/demo");
  assert.deepEqual(calls[0]?.payload, { message: "2-bed in JLT" });
  assert.equal(storage.map.get(sessionStorageKey("demo")), "sess-1");

  await client.send("Under 1.2M", {
    name: " Aisha ",
    phone: " +971500000000 ",
  });
  assert.deepEqual(calls[1]?.payload, {
    message: "Under 1.2M",
    sessionId: "sess-1",
    name: "Aisha",
    phone: "+971500000000",
  });
});

test("a stored session is reused by a fresh client (page reload)", async () => {
  const storage = memoryStorage();
  storage.setItem(sessionStorageKey("demo"), "sess-old");
  let seen: ChatPayload | undefined;
  const client = new ChatClient(
    config,
    async (_url, payload) => {
      seen = payload;
      return okResponse({ sessionId: "sess-old" });
    },
    storage,
  );
  await client.send("Hello again");
  assert.equal(seen?.sessionId, "sess-old");
});

test("storage failures never break sending", async () => {
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  const client = new ChatClient(config, async () => okResponse(), broken);
  const response = await client.send("Hi");
  assert.equal(response.sessionId, "sess-1");
  assert.equal(client.currentSessionId, "sess-1");
});

test("transport errors map to friendly ChatErrors", async () => {
  const failing = (error: unknown) =>
    new ChatClient(
      config,
      async () => {
        throw error;
      },
      null,
    );

  await assert.rejects(
    failing({ status: 404 }).send("Hi"),
    (error: unknown) => {
      assert.ok(error instanceof ChatError);
      assert.equal(error.status, 404);
      assert.match(error.message, /not available/);
      return true;
    },
  );
  await assert.rejects(
    failing({ status: 429 }).send("Hi"),
    /Too many messages/,
  );
  await assert.rejects(failing({ status: 500 }).send("Hi"), /on our side/);
  await assert.rejects(
    failing(new TypeError("fetch failed")).send("Hi"),
    /connection/,
  );
  assert.equal(mapChatError(new ChatError("keep", 400)).message, "keep");
});

test("partial api responses are normalised", async () => {
  const client = new ChatClient(
    config,
    async () => ({ sessionId: "s", reply: "ok" }) as ChatResponse,
    null,
  );
  const response = await client.send("Hi");
  assert.deepEqual(response.matchedListings, []);
  assert.equal(response.viewing, null);
  assert.equal(response.leadId, null);
});

test("contact capture triggers on ask or after 3 exchanges", () => {
  assert.equal(shouldAskContact(1, "What is your phone number?", false), true);
  assert.equal(shouldAskContact(3, "Anything else?", false), true);
  assert.equal(shouldAskContact(2, "Anything else?", false), false);
  assert.equal(shouldAskContact(5, "Your name?", true), false);
});

test("rent prices show per year, buy prices plain", () => {
  const base = {
    id: "1",
    title: "Flat",
    area: "JLT",
    city: "Dubai",
    type: "apartment",
    priceAed: 85000,
    beds: 2,
    baths: 2,
    status: "active",
  };
  assert.equal(formatPrice({ ...base, purpose: "rent" }), "AED 85,000 / year");
  assert.equal(formatPrice({ ...base, purpose: "buy" }), "AED 85,000");
});
