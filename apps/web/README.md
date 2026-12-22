# web

Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS. Public
landing plus the agent dashboard (Phase 1: listings + dashboard).

## Routes

- `/` — public landing (indexable; SEO metadata, JSON-LD, sitemap, robots)
- `/login`, `/signup` — email + Google sign-in (noindex)
- `/auth/callback` — Google OAuth landing; scrubs tokens from the URL
  fragment and enters the dashboard (noindex)
- `/dashboard` — counts from the api; leads/viewings are Phase 3 empty
  states showing 0
- `/dashboard/listings` — table with filters + pagination
- `/dashboard/listings/new`, `/dashboard/listings/[id]`,
  `/dashboard/listings/[id]/edit` — create, detail (delete confirm), edit
- `/dashboard/leads`, `/dashboard/viewings` — Phase 3 empty states
- `/dashboard/settings` — account info, role, logout

## Run without Docker

```bash
cd apps/web
npm install
NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev
```

Open http://localhost:3000. The api must be running separately
(`services/api`, port 4000) for login and listings to work.

Environment (build-time, `NEXT_PUBLIC_*`):

- `NEXT_PUBLIC_API_URL` — api base URL (default `http://localhost:4000`)
- `NEXT_PUBLIC_SITE_URL` — public site URL for canonical/OG/sitemap
  (default `http://localhost:3000`)

## State and tokens

- Redux Toolkit + RTK Query for server state; Redux slice for auth only;
  Zustand for ephemeral UI (toasts, mobile menu).
- Access token in Redux memory only. Refresh token in `localStorage`
  (decided Dec 8 — no cookie, no proxy). One central API layer refreshes
  once on 401 with a shared promise (refresh tokens are single-use, so
  parallel refreshes would look like theft), retries once, and logs out
  fully on refresh failure. Logout revokes server-side and resets the
  RTK Query cache.
- Strict CSP, zero third-party JS. Recharts is not installed; it arrives
  with Phase 4 analytics.
