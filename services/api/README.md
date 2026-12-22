# api

Node 22 / Express / TypeScript REST API. Step 2 builds auth. Listings arrive in
**Step 3**.

Scripts: `npm run dev` (tsx watch), `dev:local` (same, loads `../../infra/.env`),
`lint`, `typecheck`, `build`, `start`.

On start the api creates its tables if they are missing (`tenants`, `users`,
`refresh_tokens`). Endpoints and the auth flow are documented in the root
`README.md`.
