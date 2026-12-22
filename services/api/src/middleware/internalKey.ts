import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { config } from "../config.js";
import { HttpError } from "./errors.js";

// Service-to-service auth for /internal/*: shared secret in the
// x-internal-key header, compared in constant time.
export const requireInternalKey: RequestHandler = (req, _res, next) => {
  const provided = req.headers["x-internal-key"];
  const expected = Buffer.from(config.INTERNAL_API_KEY);
  const actual =
    typeof provided === "string" ? Buffer.from(provided) : Buffer.alloc(0);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    next(new HttpError(401, "unauthorized", "Invalid internal key"));
    return;
  }
  next();
};
