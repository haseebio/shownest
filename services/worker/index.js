// ShowNest worker — Phases 3-4.
//
// BullMQ background jobs for viewing reminders and follow-up sequences.
// Never in the request path: the api enqueues delayed jobs on the
// "followups" queue (job data { followUpId }, attempts 3, exponential
// backoff — set by the producer), and this worker processes them by
// scanning the api's due list. A 60s polling interval calls the same
// processDue() as a backstop, so reminders still go out if Redis is down
// or a job is ever lost. See lib/process-due.js for idempotency and the
// honest sending rules.
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { createProcessor } from "./lib/process-due.js";
import { createHealthServer } from "./lib/server.js";
import { createWeeklyReporter } from "./lib/weekly-report.js";

const trimSlash = (url) => url.replace(/\/+$/, "");
const config = {
  port: Number(process.env.WORKER_PORT ?? process.env.PORT ?? 4100),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  apiUrl: trimSlash(process.env.API_URL ?? "http://api:4000"),
  internalApiKey: process.env.INTERNAL_API_KEY ?? "",
  aiServiceUrl: trimSlash(
    process.env.AI_SERVICE_URL ?? "http://ai-service:8000",
  ),
  whatsappToken: process.env.WHATSAPP_TOKEN ?? "",
  pollIntervalMs: Number(process.env.POLL_INTERVAL_MS ?? 60_000),
  reportsDir: process.env.REPORTS_DIR ?? "./reports-data",
};

if (!config.internalApiKey) {
  console.warn(
    "INTERNAL_API_KEY is not set; the api will reject due-list requests",
  );
}
if (!config.whatsappToken) {
  console.warn(
    "WHATSAPP_TOKEN is not set; WhatsApp follow-ups will be marked failed, not sent",
  );
}

const { processDue } = createProcessor({ config });

// --- Redis / BullMQ -------------------------------------------------------
// Two connections: BullMQ workers block on Redis, so the queue and the
// worker must not share one. If Redis is unreachable the process stays up:
// health reports queue "disconnected" and polling keeps working.
let queueStatus = "disconnected";
function redisConnection(label) {
  const connection = new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 1_000, 30_000),
  });
  let lastState = "";
  let lastLogAt = 0;
  const setState = (state, message) => {
    // Redis-down retries alternate error/close every second; log the
    // transitions at most once per 30s, but always log recovery.
    const now = Date.now();
    if (
      state !== lastState &&
      (state === "ready" || now - lastLogAt > 30_000)
    ) {
      lastLogAt = now;
      console.log(`redis (${label}): ${message}`);
    }
    lastState = state;
  };
  connection.on("ready", () => {
    queueStatus = "connected";
    setState("ready", "connected");
  });
  connection.on("close", () => {
    queueStatus = "disconnected";
    setState(
      "close",
      "disconnected; polling continues, retrying in background",
    );
  });
  connection.on("error", (error) => {
    queueStatus = "disconnected";
    setState("error", `error (${error.message}); polling continues`);
  });
  return connection;
}

const queueConnection = redisConnection("queue");
const workerConnection = redisConnection("worker");

const queue = new Queue("followups", { connection: queueConnection });

// Redis-down retries would otherwise spam identical error lines; log each
// distinct message at most once per 30s.
const lastErrorAt = new Map();
function logErrorThrottled(label, error) {
  const key = `${label}:${error.message}`;
  const now = Date.now();
  if (now - (lastErrorAt.get(key) ?? 0) > 30_000) {
    lastErrorAt.set(key, now);
    console.error(`${label} error: ${error.message}`);
  }
}
queue.on("error", (error) => logErrorThrottled("queue", error));

const worker = new Worker(
  "followups",
  async (job) => {
    console.log(
      `job ${job.id} (followUpId ${job.data?.followUpId ?? "?"}): scanning due follow-ups`,
    );
    return processDue();
  },
  { connection: workerConnection, concurrency: 1 },
);
worker.on("failed", (job, error) => {
  console.error(
    `job ${job?.id ?? "?"} failed (attempt ${job?.attemptsMade ?? "?"}): ${error.message}`,
  );
});
worker.on("error", (error) => logErrorThrottled("worker", error));

// --- Polling backstop -----------------------------------------------------
async function poll() {
  try {
    await processDue();
  } catch (error) {
    console.error(`poll failed: ${error.message}`);
  }
}
const initialPoll = setTimeout(poll, 2_000);
const pollTimer = setInterval(poll, config.pollIntervalMs);

// --- Weekly PDF reports (Phase 4): Mondays 06:00 Asia/Dubai -------------
const weeklyReporter = createWeeklyReporter({ config });
async function weeklyTick() {
  try {
    await weeklyReporter.maybeRun();
  } catch (error) {
    console.error(`weekly report run failed: ${error.message}`);
  }
}
const weeklyTimer = setInterval(weeklyTick, 60 * 60 * 1000);
weeklyTick();

// --- Health ---------------------------------------------------------------
const server = createHealthServer(() => queueStatus);
server.listen(config.port, () => {
  console.log(
    `worker listening on :${config.port} (queue "followups", poll every ${config.pollIntervalMs}ms)`,
  );
});

// --- Graceful shutdown ------------------------------------------------------
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down`);
  clearTimeout(initialPoll);
  clearInterval(pollTimer);
  clearInterval(weeklyTimer);
  const force = setTimeout(() => process.exit(0), 10_000);
  force.unref();
  // BullMQ close can hang while Redis is unreachable; bound each step.
  const bounded = (promise, ms) =>
    Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
  try {
    await bounded(new Promise((resolve) => server.close(resolve)), 2_000);
    await bounded(worker.close(), 3_000);
    await bounded(queue.close(), 3_000);
    queueConnection.disconnect();
    workerConnection.disconnect();
  } catch (error) {
    console.error(`shutdown error: ${error.message}`);
  }
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
