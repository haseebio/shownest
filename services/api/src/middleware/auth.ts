import type { RequestHandler } from "express";
import { verifyAccessToken } from "../auth/tokens.js";
import type { Role } from "../auth/roles.js";
import { HttpError } from "./errors.js";

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(new HttpError(401, "unauthorized", "Missing bearer token"));
    return;
  }
  try {
    const claims = verifyAccessToken(header.slice("Bearer ".length));
    req.auth = {
      userId: claims.sub,
      tenantId: claims.tenantId,
      role: claims.role,
    };
    next();
  } catch {
    next(
      new HttpError(401, "invalid_token", "Invalid or expired access token"),
    );
  }
};

// Use after requireAuth. Every non-public route must declare which roles may call it.
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(new HttpError(401, "unauthorized", "Not authenticated"));
      return;
    }
    if (!roles.includes(req.auth.role)) {
      next(
        new HttpError(
          403,
          "forbidden",
          "Your role cannot access this resource",
        ),
      );
      return;
    }
    next();
  };
}
