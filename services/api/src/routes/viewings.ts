import { Router } from "express";
import { z } from "zod";
import { noShowRisk } from "../ai/client.js";
import { ROLES } from "../auth/roles.js";
import { getLead, latestQualification } from "../leads/repo.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { userReadLimiter, userWriteLimiter } from "../middleware/rateLimit.js";
import { emitToTenant } from "../realtime/socket.js";
import {
  announceViewing,
  listingInTenant,
  markLeadBooked,
} from "../viewings/booking.js";
import {
  createViewingWithFollowUps,
  listFollowUps,
  listViewings,
  toViewing,
  updateViewingStatus,
} from "../viewings/repo.js";
import {
  createViewingSchema,
  listFollowUpsQuerySchema,
  listViewingsQuerySchema,
  updateViewingSchema,
} from "../viewings/schema.js";
import { parse, wrap } from "./helpers.js";

// Dashboard viewings + follow-ups: tenant-scoped, per-user limits.
export const viewingsRouter = Router();
viewingsRouter.use(requireAuth, requireRole(...ROLES));
viewingsRouter.use(userReadLimiter, userWriteLimiter);

export const followUpsRouter = Router();
followUpsRouter.use(requireAuth, requireRole(...ROLES));
followUpsRouter.use(userReadLimiter, userWriteLimiter);

const idSchema = z.string().uuid();

viewingsRouter.get(
  "/",
  wrap(async (req, res) => {
    const q = parse(listViewingsQuerySchema, req.query);
    const { items, total } = await listViewings(req.auth!.tenantId, q);
    res.json({ items, total, limit: q.limit, offset: q.offset });
  }),
);

viewingsRouter.post(
  "/",
  wrap(async (req, res) => {
    const input = parse(createViewingSchema, req.body);
    const tenantId = req.auth!.tenantId;
    const lead = await getLead(tenantId, input.leadId);
    if (!lead) {
      throw new HttpError(404, "lead_not_found", "Lead not found");
    }
    if (!(await listingInTenant(tenantId, input.listingId))) {
      throw new HttpError(404, "listing_not_found", "Listing not found");
    }
    const qualification = await latestQualification(tenantId, lead.id);
    const risk = await noShowRisk({
      score: qualification?.score ?? null,
      timeline: qualification?.timeline ?? null,
      hasContact: Boolean(lead.phone || lead.email),
      leadAgeHours:
        Math.round(
          (Math.max(0, Date.now() - new Date(lead.created_at).getTime()) /
            3_600_000) *
            100,
        ) / 100,
    });
    const viewing = await createViewingWithFollowUps({
      tenantId,
      leadId: lead.id,
      listingId: input.listingId,
      agentId: req.auth!.userId,
      scheduledAt: new Date(input.scheduledAt),
      noShowRisk: risk,
      channel: lead.phone ? "whatsapp" : "email",
    });
    await markLeadBooked(tenantId, lead.id);
    announceViewing(tenantId, viewing, req.auth!.userId, true);
    emitToTenant(tenantId, "lead.updated", {
      id: lead.id,
      status: "booked",
      source: lead.source,
    });
    res.status(201).json({ viewing: toViewing(viewing) });
  }),
);

viewingsRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      throw new HttpError(404, "viewing_not_found", "Viewing not found");
    }
    const { status } = parse(updateViewingSchema, req.body);
    const viewing = await updateViewingStatus(
      req.auth!.tenantId,
      id.data,
      status,
    );
    if (!viewing) {
      throw new HttpError(404, "viewing_not_found", "Viewing not found");
    }
    announceViewing(req.auth!.tenantId, viewing, req.auth!.userId, false);
    res.json({ viewing: toViewing(viewing) });
  }),
);

followUpsRouter.get(
  "/",
  wrap(async (req, res) => {
    const q = parse(listFollowUpsQuerySchema, req.query);
    const { items, total } = await listFollowUps(req.auth!.tenantId, q);
    res.json({ items, total, limit: q.limit, offset: q.offset });
  }),
);
