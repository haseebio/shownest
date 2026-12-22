import { z } from "zod";

export const VIEWING_STATUSES = [
  "booked",
  "confirmed",
  "completed",
  "no_show",
  "cancelled",
] as const;
export type ViewingStatus = (typeof VIEWING_STATUSES)[number];

export const FOLLOW_UP_STATUSES = [
  "pending",
  "sent",
  "failed",
  "cancelled",
] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const listViewingsQuerySchema = z.object({
  status: z.enum(VIEWING_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListViewingsQuery = z.infer<typeof listViewingsQuerySchema>;

export const createViewingSchema = z
  .object({
    leadId: z.string().uuid(),
    listingId: z.string().uuid(),
    scheduledAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type CreateViewingInput = z.infer<typeof createViewingSchema>;

export const updateViewingSchema = z
  .object({ status: z.enum(VIEWING_STATUSES) })
  .strict();

export const listFollowUpsQuerySchema = z.object({
  status: z.enum(FOLLOW_UP_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListFollowUpsQuery = z.infer<typeof listFollowUpsQuerySchema>;

export const updateWhatsappSettingsSchema = z
  .object({
    phoneNumberId: z.string().trim().min(1).max(64).nullable(),
  })
  .strict();
