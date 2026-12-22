export type Role = "owner" | "agent" | "admin";

export interface User {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: Role;
  /** Agency chat slug for the public /chat/[subdomain] link (Phase 2). */
  subdomain?: string | null;
}

export interface SessionResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export const LISTING_TYPES = [
  "apartment",
  "villa",
  "townhouse",
  "office",
] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const PURPOSES = ["buy", "rent"] as const;
export type Purpose = (typeof PURPOSES)[number];

export const STATUSES = [
  "draft",
  "active",
  "paused",
  "sold",
  "rented",
] as const;
export type ListingStatus = (typeof STATUSES)[number];

export interface Listing {
  id: string;
  tenantId: string;
  agentId: string;
  title: string;
  area: string;
  city: string;
  type: ListingType;
  purpose: Purpose;
  priceAed: number;
  beds: number | null;
  baths: number | null;
  sizeSqft: number | null;
  description: string | null;
  photos: string[];
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ListingInput {
  title: string;
  area: string;
  city: string;
  type: ListingType;
  purpose: Purpose;
  priceAed: number;
  beds: number | null;
  baths: number | null;
  sizeSqft: number | null;
  description: string | null;
  photos: string[];
  status: ListingStatus;
}

export interface ListingListResponse {
  items: Listing[];
  total: number;
  limit: number;
  offset: number;
}

export interface ListingQuery {
  area?: string;
  type?: ListingType;
  purpose?: Purpose;
  status?: ListingStatus;
  minPrice?: number;
  maxPrice?: number;
  limit: number;
  offset: number;
}

/** Shape of every api error body: { error, message, details? }. */
export interface ApiErrorBody {
  error: string;
  message: string;
  details?: Record<string, string[]>;
}

// ---------------------------------------------------------------------------
// Phase 2: buyer chat + leads
// ---------------------------------------------------------------------------

export const LEAD_STATUSES = [
  "new",
  "qualifying",
  "qualified",
  "booked",
  "lost",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface Lead {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  source: string;
  status: LeadStatus;
  needsHuman: boolean;
  score: number | null;
  qualificationStatus: string | null;
  createdAt: string;
}

export interface Qualification {
  intent: string | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  timeline: string | null;
  area: string | null;
  bedsNeeded: number | null;
  complete: boolean;
}

export interface LeadMessage {
  role: string;
  text: string;
  createdAt: string;
}

export interface LeadDetailResponse {
  lead: Lead;
  qualification: Qualification | null;
  messages: LeadMessage[];
}

export interface LeadListResponse {
  items: Lead[];
  total: number;
  limit: number;
  offset: number;
}

export interface LeadQuery {
  status?: LeadStatus;
  source?: string;
  limit: number;
  offset: number;
}

export interface MatchedListing {
  id: string;
  title: string;
  area: string;
  city: string;
  type: ListingType;
  purpose: Purpose;
  priceAed: number;
  beds: number | null;
  baths: number | null;
  status: ListingStatus;
  photos?: string[];
}

export interface ChatRequest {
  sessionId?: string;
  message: string;
  name?: string;
  phone?: string;
  email?: string;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  qualification: Qualification;
  matchedListings: MatchedListing[];
  /** Shown listings are closest alternatives, not exact matches. */
  matchedAreClosest?: boolean;
  /** Show the inline contact form now (reply text does not also ask). */
  askContact?: boolean;
  leadId: string | null;
}

// ---------------------------------------------------------------------------
// Phase 3: viewings, follow-ups, WhatsApp settings, realtime
// ---------------------------------------------------------------------------

export const VIEWING_STATUSES = [
  "booked",
  "confirmed",
  "completed",
  "no_show",
  "cancelled",
] as const;
export type ViewingStatus = (typeof VIEWING_STATUSES)[number];

export interface Viewing {
  id: string;
  leadId: string;
  leadName: string | null;
  listingId: string;
  listingTitle: string | null;
  scheduledAt: string;
  status: ViewingStatus;
  /** 0–1 probability from the no-show model; null until scored. */
  noShowRisk: number | null;
  createdAt: string;
}

export interface ViewingListResponse {
  items: Viewing[];
  total: number;
  limit: number;
  offset: number;
}

export interface ViewingQuery {
  status?: ViewingStatus;
  limit: number;
  offset: number;
}

export interface ViewingInput {
  leadId: string;
  listingId: string;
  scheduledAt: string;
}

export interface FollowUp {
  id: string;
  leadId: string;
  leadName: string | null;
  channel: string;
  step: number;
  scheduledAt: string;
  sentAt: string | null;
  status: string;
  note: string | null;
}

export interface FollowUpListResponse {
  items: FollowUp[];
  total: number;
  limit: number;
  offset: number;
}

export interface FollowUpQuery {
  status?: string;
  limit: number;
  offset: number;
}

export interface AgencySettings {
  subdomain: string | null;
  whatsappPhoneNumberId: string | null;
  whatsappConfigured: boolean;
}

// ---------------------------------------------------------------------------
// Phase 4: analytics, media upload, audit log, legacy import
// ---------------------------------------------------------------------------

export interface AnalyticsOverview {
  leadsTotal: number;
  leadsByStatus: Record<string, number>;
  leadsBySource: Record<string, number>;
  viewingsTotal: number;
  viewingsByStatus: Record<string, number>;
  /** 0..1 share of leads that converted, computed by the api. */
  conversionRate: number;
  /** Mean lead score from the api; null when no lead has been scored. */
  avgLeadScore: number | null;
  listingsByStatus: Record<string, number>;
  followUpsByStatus: Record<string, number>;
}

export interface LeadsDailyResponse {
  items: { date: string; count: number }[];
}

export interface MarketStat {
  area: string;
  type: string;
  purpose: string;
  medianPriceAed: number;
  listingCount: number;
}

export interface MarketStatsResponse {
  items: MarketStat[];
}

export interface MediaUploadResponse {
  url: string;
  storage: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorUserId: string | null;
  createdAt: string;
  meta: Record<string, unknown> | null;
}

export interface AuditLogResponse {
  items: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface ImportListingsResponse {
  staged: number;
  imported: number;
  flagged: { row: number; reasons: string[] }[];
  staging: string;
}
