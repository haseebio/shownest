# ShowNest

ShowNest turns a WhatsApp enquiry into a qualified property viewing for Dubai
real-estate agents. A buyer messages about a listing, an AI qualifies them
(budget, timeline, area, buy or rent) and answers listing questions, a viewing
is booked, and the agent sees it live on a dashboard with automated reminders
and follow-ups.

**Status: Phases 1–4 complete (full platform)** — monorepo scaffold, auth, listings CRUD,
agent dashboard, public landing, and the AI brain: LangChain qualification
agent with RAG answers grounded in the agent's listings (pgvector), lead
scoring, public buyer chat link, and a leads dashboard with transcripts.
WhatsApp qualification and viewing booking with reminders, follow-ups,
no-show risk, and a live Socket.io pipeline are live in code (live WhatsApp
needs your Meta token in `.env`). Phase 4 adds analytics (Recharts +
Matplotlib weekly PDF), GraphQL, an Angular embeddable widget, a Django
read-only back-office, MySQL legacy import with a Python cleaning pipeline,
S3/local media, and audit logging. December 2026 polish rounds added:
hard-filter listing matching (purpose/budget/beds/type, honest
"no exact match — closest" labelling), contact capture in chat, a
floating buyer-chat widget on the landing page, short to-the-point reply
limits, a dashboard Assistant + "test as buyer" chat, friendly errors
with auto-retry, a complete navy/teal UI overhaul with Motion
micro-interactions (Next.js 15.5.31), and a free-tier deploy Blueprint
(`render.yaml`, guide in `docs/deploy-live.md`). Next step is a pilot
with real agents on real listings; demo listings stay labelled DEMO and
live WhatsApp still needs a Meta token. Nothing in this repo claims a
feature before it exists.

Research behind it (docs only, not a product claim): in our research, a Dubai
real-estate lead costs AED 525–591 on average, and 0 of 10 Dubai agencies
replied within 10 minutes. Slow first replies are the gap ShowNest is built
to close.

## Services

| Service                  | Stack                          | Port | Phase | Status                            |
| ------------------------ | ------------------------------ | ---- | ----- | --------------------------------- |
| `apps/web`               | Next.js 15, React 19, Tailwind | 3000 | 1     | Live: landing + dashboard         |
| `services/api`           | Node 22, Express 4, TypeScript | 4000 | 1     | Live: auth + listings             |
| `services/ai-service`    | FastAPI, Python 3.12           | 8000 | 2     | Live: qualify/embed/search/score  |
| `services/worker`        | Node 22 (BullMQ in Phase 3)    | 4100 | 3     | Live: BullMQ reminders/follow-ups |
| `apps/widget`            | Angular 22 (custom element)    | —    | 4     | Live: embeddable chat + booking   |
| `services/admin`         | Django 5.2 + DRF               | 8001 | 4     | Live: read-only back-office       |
| PostgreSQL 16 + pgvector | Docker                         | 5432 | 1     | Core data (embeddings Phase 2)    |
| Redis 7                  | Docker                         | 6379 | 1     | Queues/cache (first used Ph. 3)   |
| n8n                      | Docker                         | 5678 | 3     | Automations (WhatsApp Phase 3)    |

MongoDB (activity + archive, Phase 3) and MySQL (legacy import staging,
Phase 4) complete the 10-service compose stack.

## Quick start (Docker)

```bash
cd infra
cp .env.example .env
# Set real JWT secrets in .env first (the api refuses placeholder secrets
# in production):  openssl rand -hex 32   (twice, one per secret)
docker compose up -d --build
docker compose ps
```

Healthy looks like: `postgres`, `redis`, `mongo`, `mysql` **healthy**;
`api`, `web`, `n8n`, `ai-service`, `worker`, `admin` **running**. Verify:

```bash
curl http://localhost:4000/health     # {"status":"ok","db":"up"}
curl http://localhost:8000/health     # ai-service (phase 4, provider)
curl http://localhost:8001/health     # admin (phase 4)
curl http://localhost:4100/health     # worker (phase 3, queue + polling)
```

Open http://localhost:3000 — landing page, sign up, add a listing, then open
your public chat link (Settings shows it, `/chat/<your-agency>`) and chat as
a buyer: the AI qualifies you and the scored lead appears under Leads. Optional demo data (3 fictional listings, clearly labelled
DEMO, safe to run twice, sign up first):

```bash
docker compose exec -e NODE_ENV=development api node dist/db/seed.js you@example.com
```

Ports (change in `infra/.env`): web 3000, api 4000, ai-service 8000, worker
4100, admin 8001, n8n 5678, postgres 5432, redis 6379, mongo 27017, mysql 3306.

## Run without Docker

Needs Node 22+ and a PostgreSQL 16 database.

```bash
# api (terminal 1) — migrates on boot, hot reload via tsx
cd services/api
npm ci
cp ../../infra/.env.example ../../infra/.env   # set DATABASE_URL + JWT secrets
npm run dev:local

# web (terminal 2)
cd apps/web
npm ci
npm run dev              # http://localhost:3000
```

Worker: `node services/worker/index.js`. Ai-service:
`cd services/ai-service && pip install -r requirements.txt && uvicorn main:app --port 8000`.
Admin: `cd services/admin && pip install -r requirements.txt && python manage.py runserver 8001`.
Widget: `cd apps/widget && npm ci && npm run build` (embed snippet in its README).
Seed without Docker: `cd services/api && npm run seed -- you@example.com`.

## Environment

All config lives in `infra/.env` (gitignored; `infra/.env.example` holds
placeholders only, every variable documented there). The api validates its
environment at boot and exits with a clear message if anything required is
missing; in production it also refuses placeholder JWT secrets. Set `INTERNAL_API_KEY` too (api ↔ ai-service shared secret, same refusal
rule). Live AI answers need `OPENAI_API_KEY` or `GEMINI_API_KEY`; without a
key the ai-service runs a deterministic fallback engine and labels every
response `provider: "fallback"` — never faked as LLM output. Google login
stays disabled (with a clear message in the UI, never a silent failure)
until `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set and
`http://localhost:4000/auth/google/callback` is an authorized redirect URI
in Google Cloud. `NEXT_PUBLIC_*` values are baked into the web bundle at
build time (compose passes them as build args). Behind a proxy (Render), set
`TRUST_PROXY=1` so rate limiting sees the real client IP.

## Auth and token model

- Passwords: bcrypt (12 rounds). Access token: JWT, 15 minutes, kept in
  browser memory only. Refresh token: 7 days, rotating and single-use,
  stored only as a keyed hash; replaying a spent token revokes every session
  of that user (theft detection). Logout revokes the refresh token; the
  access token stays valid until it expires (max 15 minutes).
- The refresh token is returned in the JSON body and stored in
  `localStorage` — a deliberate decision: web and api live on different
  free-tier domains, where an api-set cookie would be a blocked third-party
  cookie. The trade-off is honest (`localStorage` is readable by JavaScript),
  so the mitigations matter: strict CSP, zero third-party JS, React escaping
  everywhere, short access-token life, rotation + reuse detection, and a
  shared-promise silent refresh on the web so concurrent 401s never replay a
  spent token.
- Google OAuth 2.0 with state-cookie CSRF protection. A Google email that
  already has a password account is never auto-linked (account-takeover
  guard); the api redirects to `/login?error=account_exists_use_password`.
- Roles: `owner`, `agent`, `admin`. Every listings query is scoped to the
  caller's tenant; another tenant's listing returns 404, not 403. Agents
  edit only their own listings; owners and admins edit any in the tenant.

## Rate limits (per 15 minutes, env-configurable)

| Bucket                                       | Default | Key  |
| -------------------------------------------- | ------- | ---- |
| Auth failures (signup/login/Google callback) | 5       | IP   |
| Api ceiling (`/auth`, `/listings`)           | 600     | IP   |
| Listings reads                               | 300     | user |
| Listings writes                              | 100     | user |

`/health` is exempt. Counters are in memory (per instance, reset on
restart); the Redis-backed store arrives with multi-instance hosting.
Successful auth requests are not counted; any 4xx counts, including
validation errors.

## Web routes

`/` public landing (indexable; SEO/AEO/GEO pack: metadata, canonical,
OpenGraph, Organization + SoftwareApplication JSON-LD with no ratings or
prices, visible FAQ) · `/login`, `/signup` (noindex) · `/auth/callback`
(Google) · `/dashboard` (real counts; leads/viewings are labelled Phase 3
empty states) · `/dashboard/listings` (filters + pagination) ·
`/dashboard/listings/new`, `/[id]`, `/[id]/edit` · `/dashboard/leads`,
`/viewings`, `/settings` · `/sitemap.xml` (landing only), `/robots.txt`
(app routes disallowed). Rent prices display as "AED X / year" (Dubai
convention; the stored price is yearly, no period field). Listings titled
"DEMO — …" carry a demo badge. Dark mode and responsive (390px / 1280px).

## Api reference

Base URL `http://localhost:4000`. Errors are always
`{ "error": "<code>", "message": "<text>" }`, plus `details` (field →
messages) on validation errors.

| Method | Path                    | Auth   | Request body                             | Success response                                     |
| ------ | ----------------------- | ------ | ---------------------------------------- | ---------------------------------------------------- |
| GET    | `/health`               | none   | -                                        | `200 { status, db }` (`503` if the database is down) |
| POST   | `/auth/signup`          | none   | `{ name, email, password, agencyName? }` | `201 { user, accessToken, refreshToken, expiresIn }` |
| POST   | `/auth/login`           | none   | `{ email, password }`                    | `200 { user, accessToken, refreshToken, expiresIn }` |
| POST   | `/auth/refresh`         | none   | `{ refreshToken }`                       | `200 { accessToken, refreshToken, expiresIn }`       |
| POST   | `/auth/logout`          | none   | `{ refreshToken }`                       | `204`                                                |
| GET    | `/auth/me`              | Bearer | -                                        | `200 { user }`                                       |
| GET    | `/auth/google/status`   | none   | -                                        | `200 { enabled }`, plus `message` when disabled      |
| GET    | `/auth/google`          | none   | -                                        | `302` to Google, or `503 google_not_configured`      |
| GET    | `/auth/google/callback` | none   | query `code`, `state`                    | `302` to `WEB_URL/auth/callback#access_token=…`      |
| POST   | `/listings`             | Bearer | listing fields (below)                   | `201 { listing }`                                    |
| GET    | `/listings`             | Bearer | query filters (below)                    | `200 { items, total, limit, offset }`                |
| GET    | `/listings/:id`         | Bearer | -                                        | `200 { listing }`                                    |
| PATCH  | `/listings/:id`         | Bearer | any subset of listing fields (≥1)        | `200 { listing }`                                    |
| DELETE | `/listings/:id`         | Bearer | -                                        | `204`                                                |

`user` is `{ id, tenantId, name, email, role }`; `expiresIn` is seconds
(900). Passwords: 8–72 bytes. Listing fields — required on create: `title`
(1–200), `area` (1–100), `type` (`apartment|villa|townhouse|office`),
`purpose` (`buy|rent`), `priceAed` (whole number > 0; yearly for rent).
Optional: `city` (default `Dubai`), `beds`/`baths` (≥0 or null), `sizeSqft`
(>0 or null), `description` (≤5000 or null), `photos` (≤20 http/https URLs),
`status` (`draft|active|paused|sold|rented`, default `draft`). Unknown fields
are rejected; `tenantId`/`agentId` come from the token. Filters: `area`
(contains, case-insensitive), `type`, `purpose`, `status`, `minPrice`,
`maxPrice` (inclusive), `limit` (1–100, default 20), `offset`; newest first.

Common errors: `400 validation_error`, `401 unauthorized | invalid_token |
invalid_credentials | invalid_refresh_token`, `403 forbidden`,
`404 listing_not_found`, `409 email_taken`,
`429 too_many_attempts | rate_limited`.

## Testing

Verified with automated checks against a real PostgreSQL engine
(pgvector included), latest runs December 2026: 39 api end-to-end checks
(auth, tenant isolation, token rotation and reuse detection, listings
CRUD, dashboard Assistant incl. cross-tenant isolation), 33 full-stack
smoke checks (landing SEO, security headers, indexing, seed
idempotency), 25 Phase 2 checks (embeddings stored, RAG search ranking,
multi-turn buyer chat qualification reaching complete with score, leads
dashboard APIs, cross-tenant isolation, ai-down fallback capturing the
lead with needs-human flag), 32 Phase 3 checks (signed webhook, dedupe,
consent, WhatsApp booking, socket event, worker honest failure, STOP),
25 Phase 4 checks (analytics + market median, GraphQL, audit log, media
upload + traversal guard, legacy import cleaning, weekly PDF bytes,
admin usage counts), 110 ai-service pytest tests (matching/contact,
reply limits, chat-UX regression sequence), 11 worker tests, 10 Django
admin tests, and 8 widget tests — 293 automated checks total. CI
(GitHub Actions) runs on every push: Prettier check, compose validation,
api lint/typecheck/build, web lint/typecheck/build, ai-service pytest,
worker tests, admin tests, widget test + build.

## Roadmap

- **Phase 2 — AI brain: DONE.** LangChain qualification agent (OpenAI /
  Gemini, deterministic fallback without keys), RAG over listings
  (pgvector), transparent lead scoring with a scikit-learn pipeline ready
  to train on real outcomes, public buyer chat, leads dashboard.
- **Phase 3 — WhatsApp + bookings: DONE.** Signed/idempotent WhatsApp
  webhook with consent + STOP, viewing booking from chat/WhatsApp with
  no-show risk, BullMQ worker (reminders/follow-ups, polling backstop,
  honest failed-with-note without a WhatsApp token), Socket.io live
  pipeline, MongoDB activity + archive, n8n triage workflow, PDPL draft.
- **Phase 4 — Scale + polish: DONE.** Analytics (REST + GraphQL +
  Recharts), Matplotlib weekly PDF (dashboard download + Monday worker
  run), Python data pipeline (cleaning + market stats), Angular widget,
  Django read-only admin, MySQL legacy import (Postgres staging fallback,
  labelled), S3/local media with magic-byte validation, audit log, Redis
  analytics cache + Socket.io adapter (fail-open), Pinecone alternative
  vector store (mocked-tested; live needs your keys).
  Exit: pilot with 1 real Dubai agent on real listings — that step is
  human, not code.
- **Phase 5 (later):** voice agent, billing, public launch.

Hosting: free-tier live demo via the Render Blueprint in `render.yaml`
(web/api/ai-service/worker/admin + Postgres + Redis, no custom domain);
guide and honest free-tier limits in `docs/deploy-live.md`. Cloudflare
Pages for web needs an OpenNext adapter test first (standalone output
does not static-export as-is). No unused dependencies anywhere in
the repo.
