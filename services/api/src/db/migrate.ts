import { slugify, uniqueSlug } from "../util/slug.js";
import { pool } from "./pool.js";

// Idempotent schema (Step 2: auth tables, Step 3: listings,
// Phase 2: pgvector embeddings, leads, qualifications, conversations).
const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  subdomain text UNIQUE,
  plan text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  password_hash text,
  google_id text UNIQUE,
  role text NOT NULL CHECK (role IN ('owner', 'agent', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id);

CREATE TABLE IF NOT EXISTS listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL,
  area text NOT NULL,
  city text NOT NULL DEFAULT 'Dubai',
  type text NOT NULL CHECK (type IN ('apartment', 'villa', 'townhouse', 'office')),
  purpose text NOT NULL CHECK (purpose IN ('buy', 'rent')),
  price_aed bigint NOT NULL CHECK (price_aed > 0),
  beds smallint CHECK (beds >= 0),
  baths smallint CHECK (baths >= 0),
  size_sqft integer CHECK (size_sqft > 0),
  description text,
  photos text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'sold', 'rented')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS listings_tenant_created_idx ON listings (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS listings_tenant_status_idx ON listings (tenant_id, status);

-- Phase 2: listing embeddings for RAG search (1536 dims). No vector index
-- yet: at pilot scale exact cosine search over one tenant's active listings
-- is fast and always accurate; add an HNSW index when a tenant's catalogue
-- grows into the thousands.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS embedding vector(1536);

CREATE TABLE IF NOT EXISTS leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text,
  phone text,
  email text,
  source text NOT NULL CHECK (source IN ('whatsapp', 'web', 'widget')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'qualifying', 'qualified', 'booked', 'lost')),
  needs_human boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leads_tenant_created_idx ON leads (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS qualifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  listing_id uuid REFERENCES listings(id) ON DELETE SET NULL,
  intent text CHECK (intent IN ('buy', 'rent')),
  budget_min_aed bigint,
  budget_max_aed bigint,
  timeline text,
  area text,
  beds_needed integer,
  score integer,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'complete')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS qualifications_lead_idx ON qualifications (lead_id);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('web', 'whatsapp', 'widget')),
  session_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('buyer', 'agent', 'ai', 'system')),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_conversation_created_idx
  ON messages (conversation_id, created_at);

-- Phase 3: WhatsApp + bookings. A tenant's WhatsApp business number routes
-- inbound webhooks to the tenant; unique so one number serves one agency.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_phone_number_id text UNIQUE;

CREATE TABLE IF NOT EXISTS viewings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked', 'confirmed', 'completed', 'no_show', 'cancelled')),
  no_show_risk integer CHECK (no_show_risk BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS viewings_tenant_scheduled_idx
  ON viewings (tenant_id, scheduled_at);

CREATE TABLE IF NOT EXISTS follow_ups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  viewing_id uuid REFERENCES viewings(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  step text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  sent_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'cancelled')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS follow_ups_status_scheduled_idx
  ON follow_ups (status, scheduled_at);

-- Webhook idempotency: WhatsApp can deliver the same message twice.
-- One row per processed external event; duplicates are a no-op.
CREATE TABLE IF NOT EXISTS inbound_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  external_id text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_id)
);

-- Phase 4: audit log. actor_user_id is NULL for system/AI actions.
-- Recording is fire-and-forget: it must never fail the request it describes.
CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_tenant_created_idx
  ON audit_log (tenant_id, created_at DESC);

-- Phase 4: legacy import staging fallback when MYSQL_URL is not set.
-- Rows land here first, then the ai-service pipeline cleans them and clean
-- rows are promoted to listings (status draft).
CREATE TABLE IF NOT EXISTS legacy_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  row_number integer NOT NULL,
  raw jsonb NOT NULL,
  status text NOT NULL DEFAULT 'staged'
    CHECK (status IN ('staged', 'imported', 'needs_review')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS legacy_import_rows_tenant_created_idx
  ON legacy_import_rows (tenant_id, created_at DESC);
`;

// Phase 1 tenants have no subdomain. Backfill from the agency name,
// unique-safe (slug, slug-2, slug-3, ...). Idempotent: only NULL rows.
async function backfillSubdomains(): Promise<void> {
  const missing = await pool.query<{ id: string; name: string }>(
    "SELECT id, name FROM tenants WHERE subdomain IS NULL ORDER BY created_at",
  );
  if (missing.rows.length === 0) return;
  const existing = await pool.query<{ subdomain: string }>(
    "SELECT subdomain FROM tenants WHERE subdomain IS NOT NULL",
  );
  const taken = new Set(existing.rows.map((r) => r.subdomain));
  for (const tenant of missing.rows) {
    const slug = uniqueSlug(slugify(tenant.name), taken);
    taken.add(slug);
    await pool.query(
      "UPDATE tenants SET subdomain = $1 WHERE id = $2 AND subdomain IS NULL",
      [slug, tenant.id],
    );
  }
}

export async function migrate(): Promise<void> {
  await pool.query(SCHEMA);
  await backfillSubdomains();
}
