import { Router } from "express";
import { z } from "zod";
import { embeddingSchema } from "../ai/client.js";
import { pool } from "../db/pool.js";
import { storeEmbedding, vectorLiteral } from "../listings/embedding.js";
import { dueFollowUps, markFollowUp } from "../viewings/repo.js";
import { requireInternalKey } from "../middleware/internalKey.js";
import { HttpError } from "../middleware/errors.js";
import { weeklyAggregates } from "../analytics/repo.js";
import { parse, wrap } from "./helpers.js";

// Service-to-service endpoints for the ai-service. The ai-service never
// touches the database: it reads listing text and writes embeddings only
// through here, and RAG search runs here against pgvector.
export const internalRouter = Router();
internalRouter.use(requireInternalKey);

const idSchema = z.string().uuid();

const putEmbeddingSchema = z.object({ embedding: embeddingSchema }).strict();

internalRouter.put(
  "/listings/:id/embedding",
  wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      throw new HttpError(404, "listing_not_found", "Listing not found");
    }
    const { embedding } = parse(putEmbeddingSchema, req.body);
    const stored = await storeEmbedding(id.data, embedding);
    if (!stored) {
      throw new HttpError(404, "listing_not_found", "Listing not found");
    }
    res.status(204).end();
  }),
);

const backfillQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// Listings still missing an embedding (created while the ai-service was
// down, or before Phase 2). The ai-service embeds the text and PUTs the
// vector back.
internalRouter.get(
  "/listings/backfill",
  wrap(async (req, res) => {
    const { limit } = parse(backfillQuerySchema, req.query);
    const result = await pool.query<{
      id: string;
      tenant_id: string;
      title: string;
      area: string;
      city: string;
      type: string;
      purpose: string;
      price_aed: number;
      beds: number | null;
      baths: number | null;
      description: string | null;
      status: string;
    }>(
      `SELECT id, tenant_id, title, area, city, type, purpose, price_aed,
              beds, baths, description, status
       FROM listings
       WHERE embedding IS NULL
       ORDER BY created_at, id
       LIMIT $1`,
      [limit],
    );
    res.json({
      items: result.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        title: r.title,
        area: r.area,
        city: r.city,
        type: r.type,
        purpose: r.purpose,
        priceAed: r.price_aed,
        beds: r.beds,
        baths: r.baths,
        description: r.description,
        status: r.status,
      })),
    });
  }),
);

const searchSchema = z
  .object({
    tenantId: z.string().uuid(),
    embedding: embeddingSchema,
    limit: z.number().int().min(1).max(20).default(5),
  })
  .strict();

// RAG retrieval: exact cosine search over one tenant's active listings.
// similarity = 1 - cosine distance, so 1 is identical, 0 is unrelated.
internalRouter.post(
  "/search",
  wrap(async (req, res) => {
    const input = parse(searchSchema, req.body);
    const result = await pool.query<{
      id: string;
      title: string;
      area: string;
      type: string;
      purpose: string;
      price_aed: number;
      beds: number | null;
      baths: number | null;
      similarity: number;
    }>(
      `SELECT id, title, area, type, purpose, price_aed, beds, baths,
              1 - (embedding <=> $2::vector) AS similarity
       FROM listings
       WHERE tenant_id = $1
         AND status = 'active'
         AND embedding IS NOT NULL
       ORDER BY embedding <=> $2::vector ASC, id
       LIMIT $3`,
      [input.tenantId, vectorLiteral(input.embedding), input.limit],
    );
    res.json({
      results: result.rows.map((r) => ({
        listingId: r.id,
        similarity: r.similarity,
        title: r.title,
        area: r.area,
        type: r.type,
        purpose: r.purpose,
        priceAed: r.price_aed,
        beds: r.beds,
        baths: r.baths,
      })),
    });
  }),
);

// Phase 3 worker polling backstop: due follow-ups across tenants, and the
// worker reporting each send result back. BullMQ delayed jobs are the fast
// path; this guarantees reminders still go out if Redis was down.
const dueQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

internalRouter.get(
  "/follow-ups/due",
  wrap(async (req, res) => {
    const { limit } = parse(dueQuerySchema, req.query);
    res.json({ items: await dueFollowUps(limit) });
  }),
);

const markFollowUpSchema = z
  .object({
    status: z.enum(["sent", "failed"]),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

internalRouter.patch(
  "/follow-ups/:id",
  wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      throw new HttpError(404, "follow_up_not_found", "Follow-up not found");
    }
    const input = parse(markFollowUpSchema, req.body);
    const updated = await markFollowUp(id.data, input.status, input.note);
    if (!updated) {
      throw new HttpError(404, "follow_up_not_found", "Follow-up not found");
    }
    res.status(204).end();
  }),
);

// Phase 4: weekly aggregates for the ai-service PDF report.
const weeklyQuerySchema = z.object({ tenantId: z.string().uuid() });

internalRouter.get(
  "/analytics/weekly",
  wrap(async (req, res) => {
    const { tenantId } = parse(weeklyQuerySchema, req.query);
    res.json(await weeklyAggregates(tenantId));
  }),
);

// Tenant list for the worker's weekly report run.
internalRouter.get(
  "/tenants",
  wrap(async (_req, res) => {
    const result = await pool.query<{
      id: string;
      name: string;
      subdomain: string | null;
    }>("SELECT id, name, subdomain FROM tenants ORDER BY created_at ASC");
    res.json({ items: result.rows });
  }),
);
