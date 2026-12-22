import { Router } from "express";
import { z } from "zod";
import { recordAudit } from "../audit/log.js";
import { importListings } from "../import/importer.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { userWriteLimiter } from "../middleware/rateLimit.js";
import { parse, wrap } from "./helpers.js";

// Phase 4 legacy import: owner/admin only (bulk-creates listings).
export const importRouter = Router();
importRouter.use(requireAuth, requireRole("owner", "admin"));
importRouter.use(userWriteLimiter);

const importSchema = z
  .object({ csv: z.string().min(1).max(2_000_000) })
  .strict();

importRouter.post(
  "/listings",
  wrap(async (req, res) => {
    const { csv } = parse(importSchema, req.body);
    const result = await importListings(
      req.auth!.tenantId,
      req.auth!.userId,
      csv,
    );
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "import.listings",
      entity: "listing",
      meta: {
        staged: result.staged,
        imported: result.imported,
        flagged: result.flagged.length,
        staging: result.staging,
      },
    });
    res.json(result);
  }),
);
