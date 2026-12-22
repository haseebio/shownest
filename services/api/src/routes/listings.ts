import { Router } from "express";
import { z } from "zod";
import { ROLES } from "../auth/roles.js";
import { refreshListingEmbedding } from "../listings/embedding.js";
import {
  deleteListing,
  getListing,
  insertListing,
  listListings,
  toListing,
  updateListing,
  type ListingRow,
} from "../listings/repo.js";
import {
  createListingSchema,
  listQuerySchema,
  updateListingSchema,
} from "../listings/schema.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { userReadLimiter, userWriteLimiter } from "../middleware/rateLimit.js";
import { recordAudit } from "../audit/log.js";
import { parse, wrap } from "./helpers.js";

export const listingsRouter = Router();

// Every listings route needs a valid token and a known role. All queries are
// then scoped to req.auth.tenantId inside the repo.
listingsRouter.use(requireAuth, requireRole(...ROLES));
// Per-user rate limits (reads and writes separately), after auth so the
// limiter can key on the user id.
listingsRouter.use(userReadLimiter, userWriteLimiter);

const idSchema = z.string().uuid();

function notFound(): HttpError {
  return new HttpError(404, "listing_not_found", "Listing not found");
}

// Another tenant's listing looks the same as a missing one (404, not 403).
async function loadOwnedByTenant(
  tenantId: string,
  rawId: string,
): Promise<ListingRow> {
  const id = idSchema.safeParse(rawId);
  if (!id.success) throw notFound();
  const row = await getListing(tenantId, id.data);
  if (!row) throw notFound();
  return row;
}

// Agents change only their own listings. Owners and admins change any listing in the tenant.
function assertCanModify(
  auth: NonNullable<Express.Request["auth"]>,
  row: ListingRow,
): void {
  if (auth.role === "agent" && row.agent_id !== auth.userId) {
    throw new HttpError(
      403,
      "forbidden",
      "Agents can only change their own listings",
    );
  }
}

listingsRouter.post(
  "/",
  wrap(async (req, res) => {
    const input = parse(createListingSchema, req.body);
    const row = await insertListing(
      req.auth!.tenantId,
      req.auth!.userId,
      input,
    );
    // Fire-and-forget: embedding failure never fails the listing write.
    refreshListingEmbedding(row);
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "listing.create",
      entity: "listing",
      entityId: row.id,
    });
    res.status(201).json({ listing: toListing(row) });
  }),
);

listingsRouter.get(
  "/",
  wrap(async (req, res) => {
    const q = parse(listQuerySchema, req.query);
    const { items, total } = await listListings(req.auth!.tenantId, q);
    res.json({
      items: items.map(toListing),
      total,
      limit: q.limit,
      offset: q.offset,
    });
  }),
);

listingsRouter.get(
  "/:id",
  wrap(async (req, res) => {
    const row = await loadOwnedByTenant(req.auth!.tenantId, req.params.id!);
    res.json({ listing: toListing(row) });
  }),
);

listingsRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const patch = parse(updateListingSchema, req.body);
    const existing = await loadOwnedByTenant(
      req.auth!.tenantId,
      req.params.id!,
    );
    assertCanModify(req.auth!, existing);
    const row = await updateListing(req.auth!.tenantId, existing.id, patch);
    if (!row) throw notFound();
    refreshListingEmbedding(row);
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "listing.update",
      entity: "listing",
      entityId: row.id,
      meta: { fields: Object.keys(patch) },
    });
    res.json({ listing: toListing(row) });
  }),
);

listingsRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const existing = await loadOwnedByTenant(
      req.auth!.tenantId,
      req.params.id!,
    );
    assertCanModify(req.auth!, existing);
    await deleteListing(req.auth!.tenantId, existing.id);
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "listing.delete",
      entity: "listing",
      entityId: existing.id,
    });
    res.status(204).end();
  }),
);
