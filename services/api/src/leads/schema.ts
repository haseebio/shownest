import { z } from "zod";

export const LEAD_SOURCES = ["whatsapp", "web", "widget"] as const;
export const LEAD_STATUSES = [
  "new",
  "qualifying",
  "qualified",
  "booked",
  "lost",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const listLeadsQuerySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListLeadsQuery = z.infer<typeof listLeadsQuerySchema>;

export const updateLeadSchema = z
  .object({
    status: z.enum(LEAD_STATUSES).optional(),
    needsHuman: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.status !== undefined || v.needsHuman !== undefined, {
    message: "Provide status and/or needsHuman",
  });

export const publicChatSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(200).optional(),
    message: z.string().trim().min(1).max(2000),
    name: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().min(3).max(30).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
  })
  .strict();
export type PublicChatInput = z.infer<typeof publicChatSchema>;
