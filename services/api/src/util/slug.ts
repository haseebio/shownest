// Tenant subdomain slugs. The public chat page lives at
// /chat/<subdomain>, so every tenant needs a stable, URL-safe, unique slug
// derived from its agency name.

const RESERVED = new Set([
  "www",
  "api",
  "app",
  "admin",
  "dashboard",
  "login",
  "signup",
  "chat",
  "internal",
  "public",
  "health",
  "shownest",
]);

const MAX_SLUG_LENGTH = 40;

export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
  return slug || "agency";
}

// First free slug for `base` given the set of taken subdomains:
// base, base-2, base-3, ... Reserved words are treated as taken.
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  let candidate = base;
  let suffix = 2;
  while (RESERVED.has(candidate) || taken.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}
