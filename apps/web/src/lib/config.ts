export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

/**
 * ai-service origin for the weekly report PDF. Null when not configured —
 * the settings button then renders disabled with an honest note instead of
 * linking somewhere that does not exist.
 */
export const AI_URL = process.env.NEXT_PUBLIC_AI_URL ?? null;

/**
 * Agency subdomain for the landing-page chatbot widget. Build-time var:
 * set NEXT_PUBLIC_CHAT_SUBDOMAIN and rebuild web. Null when unset — the
 * widget then asks the visitor for their agency code instead of guessing
 * a tenant.
 */
export const CHAT_SUBDOMAIN =
  process.env.NEXT_PUBLIC_CHAT_SUBDOMAIN?.trim() || null;
