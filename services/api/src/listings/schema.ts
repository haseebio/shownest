import { z } from "zod";

export const LISTING_TYPES = [
  "apartment",
  "villa",
  "townhouse",
  "office",
] as const;
export const PURPOSES = ["buy", "rent"] as const;
export const STATUSES = [
  "draft",
  "active",
  "paused",
  "sold",
  "rented",
] as const;

const httpUrl = z
  .string()
  .max(2048)
  .url()
  .refine(
    (u) => /^https?:\/\//i.test(u),
    "must start with http:// or https://",
  );

const fields = {
  title: z.string().trim().min(1).max(200),
  area: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  type: z.enum(LISTING_TYPES),
  purpose: z.enum(PURPOSES),
  priceAed: z.number().int().positive().max(10_000_000_000),
  beds: z.number().int().min(0).max(50).nullable(),
  baths: z.number().int().min(0).max(50).nullable(),
  sizeSqft: z.number().int().positive().max(1_000_000).nullable(),
  description: z.string().trim().max(5000).nullable(),
  photos: z.array(httpUrl).max(20),
  status: z.enum(STATUSES),
};

// Required: title, area, type, purpose, priceAed. Unknown keys are rejected.
export const createListingSchema = z
  .object({
    title: fields.title,
    area: fields.area,
    city: fields.city.default("Dubai"),
    type: fields.type,
    purpose: fields.purpose,
    priceAed: fields.priceAed,
    beds: fields.beds.default(null),
    baths: fields.baths.default(null),
    sizeSqft: fields.sizeSqft.default(null),
    description: fields.description.default(null),
    photos: fields.photos.default([]),
    status: fields.status.default("draft"),
  })
  .strict();

export const updateListingSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, "at least one field is required");

export const listQuerySchema = z
  .object({
    area: z.string().trim().min(1).max(100).optional(),
    type: fields.type.optional(),
    purpose: fields.purpose.optional(),
    status: fields.status.optional(),
    minPrice: z.coerce.number().int().positive().optional(),
    maxPrice: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    {
      message: "minPrice must be less than or equal to maxPrice",
      path: ["minPrice"],
    },
  );

export type CreateListingInput = z.infer<typeof createListingSchema>;
export type UpdateListingInput = z.infer<typeof updateListingSchema>;
export type ListQuery = z.infer<typeof listQuerySchema>;
