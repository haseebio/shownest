import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { config } from "../config.js";

// BullMQ producer for follow-up jobs. The worker consumes queue "followups"
// with delayed jobs { followUpId }. Lazy: no connection until the first
// enqueue. Enqueue failure is logged only — the follow_ups row stays
// pending and the worker's polling backstop (GET /internal/follow-ups/due)
// picks it up, so a Redis outage delays reminders, never loses them.
let queue: Queue | null = null;
let warnedNoRedis = false;

function getQueue(): Queue | null {
  if (!config.REDIS_URL) {
    if (!warnedNoRedis) {
      console.log(
        "REDIS_URL not set: follow-ups rely on worker polling backstop",
      );
      warnedNoRedis = true;
    }
    return null;
  }
  if (!queue) {
    // Fail fast when Redis is down: enqueue must never block a booking.
    // The polling backstop owns delivery in that case.
    const connection = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 1000, 30000),
    });
    connection.on("error", (err) => {
      console.error("Redis (followups) error:", err.message);
    });
    queue = new Queue("followups", { connection });
  }
  return queue;
}

export async function enqueueFollowUp(
  followUpId: string,
  scheduledAt: Date,
): Promise<void> {
  const q = getQueue();
  if (!q) return;
  try {
    const delay = Math.max(0, scheduledAt.getTime() - Date.now());
    await Promise.race([
      q.add(
        "send-follow-up",
        { followUpId },
        {
          delay,
          jobId: `followup-${followUpId}`,
          attempts: 3,
          backoff: { type: "exponential", delay: 5000 },
        },
      ),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("enqueue timeout")), 3000),
      ),
    ]);
  } catch (err) {
    console.error(
      `Follow-up enqueue failed for ${followUpId} (polling backstop will catch it):`,
      err instanceof Error ? err.message : err,
    );
  }
}
