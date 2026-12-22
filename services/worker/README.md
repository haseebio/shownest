# worker (BullMQ + Redis) — Phase 3

Background jobs for ShowNest: viewing reminders and follow-up sequences.
Never in the request path — the api enqueues, this service sends.

## How it works

Two triggers call the same `processDue()`:

1. **BullMQ jobs** on the `followups` queue (Redis). The api producer adds a
   delayed job per follow-up: data `{ followUpId }`, `attempts: 3`,
   exponential backoff. The job is a trigger, not the payload — processing
   scans the api's due list (`GET /internal/follow-ups/due?limit=100`,
   `x-internal-key` header) and sends everything due.
2. **Polling backstop** every `POLL_INTERVAL_MS` (default 60s), plus once
   shortly after boot. If Redis is down or a job is lost, reminders still
   go out; health reports `queue: "disconnected"` and the process never
   crash-loops on Redis absence.

Scanning (instead of fetching one row) is the idempotency mechanism: once a
follow-up is PATCHed `sent`/`failed` it leaves the due list, so a duplicate
job or overlapping poll finds nothing to re-send. An in-process lock also
prevents two scans running at once. If the due list itself is unreachable,
`processDue()` throws — BullMQ retries the job with backoff, the poller
logs and waits for the next tick.

## Honest sending rules

A follow-up is marked `sent` only after the provider accepts the message:

- **WhatsApp** (`WHATSAPP_TOKEN` set, follow-up has `whatsappPhoneNumberId`
  - `leadPhone`): text via Graph API `v21.0/{phoneNumberId}/messages`. The
    body comes from ai-service `POST /followup` (10s timeout); if ai-service
    is down or returns nothing usable, a built-in template per step
    (`reminder_24h`, `reminder_2h`, `followup_next_day` with STOP opt-out) is
    sent instead.
- **No token / missing phone ids**: marked `failed` with a clear note
  ("WhatsApp token not configured") so the dashboard shows why; the agent
  can re-queue after configuring. Nothing is ever faked as sent.
- **Email**: no provider in Phase 3 — marked `failed`, note
  "email provider not configured (Phase 4)".

Results are written back with `PATCH /internal/follow-ups/{id}`
(`{ status, note? }`, `x-internal-key` header). All HTTP calls have a 10s
timeout. SIGTERM/SIGINT close the health server, worker, queue, and Redis
connections gracefully.

## Environment

| Variable           | Default                  | Purpose                                 |
| ------------------ | ------------------------ | --------------------------------------- |
| `WORKER_PORT`      | `4100`                   | Health endpoint port                    |
| `REDIS_URL`        | `redis://localhost:6379` | BullMQ queue                            |
| `API_URL`          | `http://api:4000`        | Internal follow-ups API                 |
| `INTERNAL_API_KEY` | —                        | `x-internal-key` for internal API calls |
| `AI_SERVICE_URL`   | `http://ai-service:8000` | Message wording (`POST /followup`)      |
| `WHATSAPP_TOKEN`   | —                        | WhatsApp Cloud API token                |
| `POLL_INTERVAL_MS` | `60000`                  | Polling backstop interval               |

## Run it

Docker (from `infra/`): `docker compose up -d worker`, then
`curl http://localhost:4100/health` →
`{"status":"ok","service":"worker","phase":3,"queue":"connected","polling":true}`

Without Docker: `npm ci && npm start` (needs Redis for the queue; without
it, health + polling still run). Tests: `npm test` (node:test, mocked
fetch, no Redis needed).
