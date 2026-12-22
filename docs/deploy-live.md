# ShowNest — go-live deploy guide (free tier, no custom domain)

Checked 2026-12-22 against Render/Cloudflare docs and December 2026
comparisons. Limits change; re-check before relying on a number.

## Recommended live-demo subset

**web + api + ai-service + Postgres + Redis** (worker + admin optional).
That is what `render.yaml` at the repo root declares. Mongo/MySQL/n8n stay
local-only: activity archive, legacy import staging and automations degrade
honestly without them (labelled fallbacks already in code).

Why web on Render, not Cloudflare Pages (the earlier plan): `apps/web`
builds `output: "standalone"` with server `headers()` (CSP) and a dynamic
`/chat/[subdomain]` route. That does not static-export to Pages as-is.
Cloudflare Pages free is generous (unlimited static bandwidth/requests,
500 builds/month, 1 concurrent, 20-min timeout, 20,000 files, 25 MiB/file —
Cloudflare Pages limits, re-checked 2026-12-07), but Next.js there needs
the OpenNext adapter, which is **untested on this codebase**. Do that as a
separate tested step later; the Docker image on Render is the proven path.

## Honest free-tier limits (Render)

Sources: Render "Deploy for Free" docs; Render pricing; December 2026
checks (socketjournal.com/render-free-tier-deploy, checked 2026-12-10;
flaviocopes.com/hosting-free-tiers, updated 2026-12-17).

- Free web service: 0.1 CPU, 512 MB RAM. **Sleeps after 15 min without
  traffic; wake takes about 1 minute** (loading page). First click after
  idle will feel broken unless you warn visitors / warm it before a demo.
- **750 free instance hours per workspace per month, shared across all
  free services.** Five services awake 24/7 would need ~3,600. Sleeping
  services use none, so a demo that mostly sleeps fits; a busy pilot
  does not. If hours run out, free services suspend until next month.
- **Free Postgres: 1 GB, one per workspace, expires 30 days after
  creation**, then 14-day grace to upgrade before deletion. No backups.
  Put the expiry date in your calendar the day you create it; export
  before day 30. pgvector is supported (`CREATE EXTENSION vector;` —
  Render Postgres extensions doc; the api migration already runs it).
- Free Key Value (Redis): 25 MB RAM, 50 connections. Enough for queues
  at demo scale.
- Hobby workspace: 5 GB outbound bandwidth/month, 500 build minutes/month.
- Filesystem is ephemeral: uploaded listing photos on local disk
  (`MEDIA_DIR`) vanish on redeploy/restart. Use photo URLs, or set
  `AWS_*` for S3, before a real pilot.
- Background workers are paid-only on Render; the worker runs as a free
  web service here and sleeps when idle. Reminders then depend on the
  api polling backstop. Fine for demo, not for a paying agent.
- Render's own docs: free instances are not for production applications.

First paid step when a pilot is real: always-on instance from $7/month
per service + Postgres from $6/month (December 2026 list prices).

## Deploy steps (Render Blueprint)

1. Push repo to GitHub (see numbers doc for commands). Confirm `.env`
   is not in the commit.
2. Render Dashboard → New → Blueprint → select the repo. It reads
   `render.yaml` and creates web/api/ai/worker/admin + Postgres + Redis.
3. Fill the `sync: false` values when prompted / after first deploy:
   `GEMINI_API_KEY` (secret, from aistudio.google.com/apikey),
   `NEXT_PUBLIC_API_URL` = api URL, `NEXT_PUBLIC_SITE_URL` = web URL,
   `AI_SERVICE_URL`, `API_URL`, `WEB_URL`, `CORS_ORIGINS` = web URL.
4. Manual redeploy **web** (NEXT*PUBLIC*\* are baked at build time) and
   **api** (picks up AI_SERVICE_URL/CORS).
5. Verify: `curl https://shownest-api.onrender.com/health`,
   `.../shownest-ai.../health` (provider gemini), open web URL, sign up,
   seed DEMO listings, run one buyer chat end to end.
6. Note the Postgres creation date + 30 days in your calendar.

Service names in `render.yaml` (`shownest-web` etc.) become the
`*.onrender.com` subdomains if free; if taken, Render suffixes them —
update the URL env vars to whatever it actually assigns.

## Env var checklist (names only)

Secret = never commit, set only in Render dashboard / local `.env`.

| Var                                            | Service         | Secret | Value comes from                                                             |
| ---------------------------------------------- | --------------- | ------ | ---------------------------------------------------------------------------- |
| DATABASE_URL                                   | api, admin      | yes    | Render Postgres (auto in Blueprint)                                          |
| REDIS_URL                                      | api, worker     | yes    | Render Key Value (auto)                                                      |
| JWT_ACCESS_SECRET / JWT_REFRESH_SECRET         | api             | yes    | generated (Blueprint) / `openssl rand -hex 32`                               |
| INTERNAL_API_KEY                               | api, ai, worker | yes    | generated once, shared group                                                 |
| GEMINI_API_KEY                                 | ai              | yes    | aistudio.google.com/apikey                                                   |
| GEMINI_MODEL                                   | ai              | no     | `gemini-3.8-flash`                                                           |
| OPENAI_API_KEY / OPENAI_MODEL                  | ai              | yes/no | optional alternative provider                                                |
| AI_SERVICE_URL                                 | api, worker     | no     | ai service URL                                                               |
| API_URL                                        | worker          | no     | api service URL                                                              |
| WEB_URL / CORS_ORIGINS                         | api             | no     | web service URL                                                              |
| TRUST_PROXY                                    | api             | no     | `1` on Render                                                                |
| NEXT_PUBLIC_API_URL                            | web (build)     | no     | api service URL                                                              |
| NEXT_PUBLIC_SITE_URL                           | web (build)     | no     | web service URL                                                              |
| NEXT_PUBLIC_CHAT_SUBDOMAIN                     | web (build)     | no     | optional: pins landing chat to one agency                                    |
| GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI       | api             | yes    | optional; Google Cloud console, redirect = api URL + `/auth/google/callback` |
| WHATSAPP_TOKEN / VERIFY_TOKEN / APP_SECRET     | api             | yes    | optional; Meta app (live WhatsApp)                                           |
| MONGO_URL / MYSQL_URL                          | api             | yes    | optional; unset = labelled fallback                                          |
| AWS_REGION / ACCESS_KEY_ID / SECRET_ACCESS_KEY | api             | yes    | optional; S3 media instead of local disk                                     |
| DJANGO_SECRET_KEY / ADMIN_API_KEY              | admin           | yes    | generated (Blueprint)                                                        |
| ALLOWED_HOSTS                                  | admin           | no     | `.onrender.com`                                                              |
| VECTOR*STORE / PINECONE*\*                     | ai              | yes    | optional; default pgvector                                                   |

Local-only vars (ports, POSTGRES*\*, RATE_LIMIT*\*, PG_POOL_MAX, MEDIA_DIR)
are documented in `infra/.env.example`.

## Cloudflare Pages (later, after adapter test)

If/when web moves to Pages: build command needs the OpenNext adapter
(`npx @opennextjs/cloudflare build`), output `.open-next/assets`,
`nodejs_compat` flag, env vars `NEXT_PUBLIC_API_URL` +
`NEXT_PUBLIC_SITE_URL` set in Pages settings (build-time). Test chat,
Socket.io CSP origins and headers on a preview deploy before pointing
the portfolio link at it. Until then this section is a plan, not a claim.
