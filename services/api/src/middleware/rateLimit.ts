import type { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";

const WINDOW_MS = 15 * 60 * 1000;

function tooMany(message: string) {
  return (_req: Request, res: Response) => {
    res.status(429).json({ error: "rate_limited", message });
  };
}

// 5 failed attempts per 15 minutes per IP. Successful requests are not counted.
export const authLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => {
    res.status(429).json({
      error: "too_many_attempts",
      message: "Too many failed attempts. Try again in 15 minutes.",
    });
  },
});

// Generous per-IP ceiling on api routes (health is exempt). Bites scripts
// and abuse, never a person using the dashboard.
export const ipLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: config.RATE_LIMIT_IP_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many requests. Try again in a few minutes."),
});

// Per-user buckets, mounted after requireAuth so req.auth exists. Reads and
// writes are limited separately: writes are the expensive, abusable side.
function userKey(req: Request): string {
  // Mounted after requireAuth, so userId always exists. The shared
  // "anonymous" bucket is an unreachable but safe fallback.
  return req.auth?.userId ?? "anonymous";
}

export const userReadLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: config.RATE_LIMIT_USER_READ_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: userKey,
  skip: (req) => req.method !== "GET",
  handler: tooMany("Too many requests. Try again in a few minutes."),
});

export const userWriteLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: config.RATE_LIMIT_USER_WRITE_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: userKey,
  skip: (req) => req.method === "GET" || req.method === "HEAD",
  handler: tooMany("Too many changes. Try again in a few minutes."),
});

// Public buyer chat is unauthenticated and every message costs an AI call,
// so the per-IP limit is strict.
export const publicChatLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: config.RATE_LIMIT_PUBLIC_CHAT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many messages. Try again in a few minutes."),
});
