# admin (Django + DRF) — Phase 4

Internal back-office for the ShowNest platform owner: tenants, agents
(users), leads, viewings, and usage counts. It reads the same PostgreSQL
database the api owns and **never writes product data** — every product
model is `managed=False`, Django admin is view-only (add/change/delete
disabled), and the APIs are read-only viewsets. The only tables Django
writes are its own admin/auth/session tables.

## Run

Docker (port 8001, gunicorn, non-root, WhiteNoise serves admin static):

```bash
docker build -t shownest-admin .
docker run --rm -p 8001:8001 \
  -e DATABASE_URL=postgres://shownest:shownest@host.docker.internal:5432/shownest \
  -e DJANGO_DEBUG=0 -e DJANGO_SECRET_KEY=<real-secret> \
  -e ADMIN_API_KEY=<real-key> -e ALLOWED_HOSTS=localhost \
  shownest-admin
```

First boot against a database: create Django's own tables once
(`python manage.py migrate` — this touches only Django admin/auth/session
tables, never product tables), then `python manage.py createsuperuser` for
the `/admin/` UI.

Local without Docker (sqlite fallback when `DATABASE_URL` is unset — for
tests/dev only, product tables will be empty):

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
ADMIN_API_KEY=dev-key python manage.py runserver 8001
```

## Environment

| Variable            | Meaning                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | `postgres://user:pass@host:5432/db` (compose sets this). Unset = sqlite fallback for tests/local.         |
| `DJANGO_SECRET_KEY` | Required real value when `DJANGO_DEBUG=0`; the dev default `change-me-dev-only` is refused in production. |
| `DJANGO_DEBUG`      | `1` (default, local) or `0` (production).                                                                 |
| `ALLOWED_HOSTS`     | Comma-separated hostnames. Default `localhost,127.0.0.1`.                                                 |
| `ADMIN_API_KEY`     | Shared key for the read APIs. Unset = every API request denied.                                           |

## Endpoints

`GET /health` is public. Every `/api/` route requires header
`X-Admin-Key: <ADMIN_API_KEY>` (missing key = 401, wrong key = 403, JSON
error body). Lists paginate at 50 per page.

| Method | Path                 | Notes                                                                          |
| ------ | -------------------- | ------------------------------------------------------------------------------ |
| GET    | `/health`            | `{status, service: "admin", phase: 4}`                                         |
| GET    | `/api/tenants/`      | With `user_count`, `lead_count`, `listing_count`                               |
| GET    | `/api/tenants/{id}/` | Single tenant with counts                                                      |
| GET    | `/api/users/`        | Agents; filters `tenant`, `role`. No password hashes, ever                     |
| GET    | `/api/leads/`        | Filters `tenant`, `status`, `source`                                           |
| GET    | `/api/viewings/`     | Filters `tenant`, `status`                                                     |
| GET    | `/api/usage/`        | `{tenants, users, listings, leads, viewings, leadsBySource, viewingsByStatus}` |
| GET    | `/admin/`            | Django admin UI, read-only product models                                      |

Write methods (POST/PUT/PATCH/DELETE) return 405 — by design.

## Tests

```bash
python manage.py test
```

Runs on sqlite; the unmanaged product tables are created explicitly in the
test setup. Covers health, key rejection (401/403), usage counts, tenant
counts, filters, secret hiding, and write rejection.
