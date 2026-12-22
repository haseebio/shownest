import { Router } from "express";
import { z } from "zod";
import { getOverview, leadsDaily, marketStats } from "../analytics/repo.js";
import { ROLES } from "../auth/roles.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { userReadLimiter } from "../middleware/rateLimit.js";
import { parse, wrap } from "./helpers.js";

// Phase 4 analytics: tenant-scoped, any known role may read.
export const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireRole(...ROLES));
analyticsRouter.use(userReadLimiter);

analyticsRouter.get(
  "/overview",
  wrap(async (req, res) => {
    res.json(await getOverview(req.auth!.tenantId));
  }),
);

const dailyQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
});

analyticsRouter.get(
  "/leads-daily",
  wrap(async (req, res) => {
    const { days } = parse(dailyQuerySchema, req.query);
    res.json({ items: await leadsDaily(req.auth!.tenantId, days) });
  }),
);

analyticsRouter.get(
  "/market",
  wrap(async (req, res) => {
    res.json({ items: await marketStats(req.auth!.tenantId) });
  }),
);
