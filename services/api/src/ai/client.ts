import { z } from "zod";
import { config } from "../config.js";

// Client for the ai-service (FastAPI). Services talk over HTTP only; the
// ai-service never touches the database. Every response is zod-validated —
// a malformed AI reply must fall back, never corrupt stored data.

export const EMBEDDING_DIMS = 1536;

const embeddingSchema = z.array(z.number().finite()).length(EMBEDDING_DIMS);

export const qualificationSchema = z.object({
  intent: z.enum(["buy", "rent"]).nullable(),
  budgetMinAed: z.number().int().nonnegative().nullable(),
  budgetMaxAed: z.number().int().nonnegative().nullable(),
  timeline: z.string().max(200).nullable(),
  area: z.string().max(100).nullable(),
  bedsNeeded: z.number().int().min(0).max(50).nullable(),
  propertyType: z
    .string()
    .max(50)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  complete: z.boolean(),
});
export type Qualification = z.infer<typeof qualificationSchema>;

const proposedViewingSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }),
  listingId: z.string().uuid().nullable(),
});
export type ProposedViewing = z.infer<typeof proposedViewingSchema>;

const qualifyResponseSchema = z.object({
  reply: z.string().min(1).max(4000),
  provider: z.string().max(100),
  qualification: qualificationSchema,
  score: z.number().int().min(0).max(100).nullable(),
  matchedListingIds: z.array(z.string().uuid()).max(10),
  // Phase 3: set when the buyer agreed a viewing time in chat. Optional so
  // an older ai-service response still validates (treated as no proposal).
  proposedViewing: proposedViewingSchema
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  // Contact the buyer gave in chat, extracted by the ai-service; stored on
  // the lead. Optional so an older ai-service still validates.
  contact: z
    .object({
      name: z.string().max(200).nullable(),
      phone: z.string().max(50).nullable(),
      email: z.string().max(320).nullable(),
    })
    .optional()
    .transform((v) => v ?? { name: null, phone: null, email: null }),
  matchedAreClosest: z
    .boolean()
    .optional()
    .transform((v) => v ?? false),
  // Web chat shows its inline contact form when true; the reply text
  // does not repeat the ask (one ask only, Dec 17).
  askContact: z
    .boolean()
    .optional()
    .transform((v) => v ?? false),
});
export type QualifyResponse = z.infer<typeof qualifyResponseSchema>;

const embedResponseSchema = z.object({
  embedding: embeddingSchema,
  provider: z.string().max(100),
});

export interface QualifyRequest {
  tenantId: string;
  channel: "web" | "whatsapp";
  conversation: { role: string; text: string }[];
  contact: {
    name: string | null;
    phone: string | null;
    email: string | null;
  };
}

async function postJson(
  path: string,
  body: unknown,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.AI_SERVICE_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`ai-service ${path} responded ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Throws on timeout, HTTP error, or invalid response shape. Callers decide
// the fallback (public chat: canned reply + needs_human; embed: log + NULL).
export async function qualify(input: QualifyRequest): Promise<QualifyResponse> {
  const data = await postJson("/qualify", input, 10_000);
  return qualifyResponseSchema.parse(data);
}

export async function embed(text: string): Promise<number[]> {
  const data = await postJson("/embed", { text }, 10_000);
  return embedResponseSchema.parse(data).embedding;
}

export interface NoShowRiskInput {
  score: number | null;
  timeline: string | null;
  hasContact: boolean;
  leadAgeHours: number;
}

// Best-effort: any failure (timeout, HTTP error, bad shape) returns null
// and the viewing is stored without a risk score. Never blocks booking.
export async function noShowRisk(
  input: NoShowRiskInput,
): Promise<number | null> {
  try {
    const data = await postJson("/no-show-risk", input, 5_000);
    const parsed = z
      .object({
        risk: z.number().int().min(0).max(100).optional(),
        noShowRisk: z.number().int().min(0).max(100).optional(),
      })
      .parse(data);
    return parsed.risk ?? parsed.noShowRisk ?? null;
  } catch (err) {
    console.error(
      "No-show risk failed, storing viewing without it:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

// Phase 4 data pipeline: clean staged legacy-import rows. Throws on
// timeout/HTTP error; the import caller flags every row needs_review with
// reason ai_unavailable and imports nothing. Response shape is validated
// by the importer (it accepts the pipeline's row verdicts).
export async function cleanListingRows(
  rows: Record<string, unknown>[],
): Promise<unknown> {
  return postJson("/pipeline/clean", { rows }, 30_000);
}

export { embeddingSchema };
