import { Router } from "express";
import { z } from "zod";
import { listAuditLog, toAuditEntry } from "../audit/log.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { userReadLimiter } from "../middleware/rateLimit.js";
import { parse, wrap } from "./helpers.js";

// Phase 4 audit log read: owner/admin only (it shows who did what).
export const auditRouter = Router();
auditRouter.use(requireAuth, requireRole("owner", "admin"));
auditRouter.use(userReadLimiter);

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

auditRouter.get(
  "/",
  wrap(async (req, res) => {
    const q = parse(querySchema, req.query);
    const { items, total } = await listAuditLog(
      req.auth!.tenantId,
      q.limit,
      q.offset,
    );
    res.json({
      items: items.map(toAuditEntry),
      total,
      limit: q.limit,
      offset: q.offset,
    });
  }),
);
