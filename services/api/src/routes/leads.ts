import { Router } from "express";
import { z } from "zod";
import { ROLES } from "../auth/roles.js";
import {
  getLead,
  latestQualification,
  leadTranscript,
  listLeads,
  toLead,
  toQualification,
  updateLead,
} from "../leads/repo.js";
import { listLeadsQuerySchema, updateLeadSchema } from "../leads/schema.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { userReadLimiter, userWriteLimiter } from "../middleware/rateLimit.js";
import { recordActivity } from "../mongo/activity.js";
import { emitToTenant } from "../realtime/socket.js";
import { recordAudit } from "../audit/log.js";
import { parse, wrap } from "./helpers.js";

// Dashboard leads: tenant-scoped, same auth + per-user limits as listings.
export const leadsRouter = Router();
leadsRouter.use(requireAuth, requireRole(...ROLES));
leadsRouter.use(userReadLimiter, userWriteLimiter);

const idSchema = z.string().uuid();

function notFound(): HttpError {
  return new HttpError(404, "lead_not_found", "Lead not found");
}

leadsRouter.get(
  "/",
  wrap(async (req, res) => {
    const q = parse(listLeadsQuerySchema, req.query);
    const { items, total } = await listLeads(req.auth!.tenantId, q);
    res.json({ items, total, limit: q.limit, offset: q.offset });
  }),
);

leadsRouter.get(
  "/:id",
  wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw notFound();
    const tenantId = req.auth!.tenantId;
    const lead = await getLead(tenantId, id.data);
    if (!lead) throw notFound();
    const [qualification, messages] = await Promise.all([
      latestQualification(tenantId, lead.id),
      leadTranscript(tenantId, lead.id),
    ]);
    res.json({
      lead: toLead(lead),
      qualification: qualification ? toQualification(qualification) : null,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        createdAt: m.created_at,
      })),
    });
  }),
);

leadsRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw notFound();
    const patch = parse(updateLeadSchema, req.body);
    const before = patch.status
      ? await getLead(req.auth!.tenantId, id.data)
      : null;
    const lead = await updateLead(req.auth!.tenantId, id.data, patch);
    if (!lead) throw notFound();
    emitToTenant(req.auth!.tenantId, "lead.updated", {
      id: lead.id,
      status: lead.status,
      source: lead.source,
      needsHuman: lead.needs_human,
    });
    if (patch.status && before && before.status !== lead.status) {
      recordAudit({
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        action: "lead.status_change",
        entity: "lead",
        entityId: lead.id,
        meta: { from: before.status, to: lead.status },
      });
    }
    recordActivity({
      tenantId: req.auth!.tenantId,
      actor: req.auth!.userId,
      action: "lead.updated",
      entity: "lead",
      entityId: lead.id,
    });
    res.json({ lead: toLead(lead) });
  }),
);
