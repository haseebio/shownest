# widget (Angular) — embeddable buyer chat + viewing booking

An embeddable widget an agent drops on their own website: a floating chat
launcher opens a panel where a buyer describes what they want, sees matched
listings, shares contact details, and books a viewing conversationally —
without leaving the agent's page.

Built with **Angular 22.3.3** (standalone component, zoneless, signals),
packaged as a `<shownest-widget>` custom element (Angular Elements) so it
embeds in any site regardless of its stack. No NgModules, no zone.js, no
forms library — 6 runtime dependencies, all exact-pinned.

## Embed on an agency site

Host the built `main.js` anywhere static (the component styles travel inside
it; `styles.css` in the build output is only for the local demo page), then:

```html
<script>
  window.ShownestWidget = {
    apiUrl: "https://api.shownest.example",
    subdomain: "your-agency",
    agencyName: "Your Agency",
  };
</script>
<shownest-widget></shownest-widget>
<script
  type="module"
  src="https://cdn.shownest.example/widget/main.js"
></script>
```

Config is read once at bootstrap, so `window.ShownestWidget` must be set
**before** the script loads. Missing fields fall back to local-demo defaults
(`apiUrl: http://localhost:4000`, `subdomain: demo`, `agencyName: ShowNest`).

**CORS:** the ShowNest api must allow the agency site's origin — add it to
the api's `CORS_ORIGINS`. Without that the browser blocks every chat call
and the widget shows its connection-error state.

## How it works

- Floating launcher → chat panel (header shows `agencyName`). On mobile the
  panel goes full-screen.
- Every buyer message posts to the api; matched listings render as cards
  (rent shown as "AED X / year", Dubai convention), and a non-null `viewing`
  in the response renders a "✓ Viewing booked" confirmation card. Booking is
  conversational: the buyer proposes a time in chat, the api books it.
- Inline name + phone capture appears when the agent reply asks for contact
  details or after 3 buyer exchanges, whichever comes first. Submitting sends
  the details with a chat turn so the lead is created immediately; the
  details also ride along on later messages.
- Session id is kept in `sessionStorage` per subdomain
  (`shownest.widget.session.<subdomain>`), so a page reload continues the
  conversation; a new tab/session starts fresh. Storage failures (private
  mode) degrade to in-memory only.
- Typing indicator while waiting; errors show a friendly message with a
  Retry button that resends the failed message without duplicating the
  buyer bubble. `aria-live` conversation region, labelled controls,
  keyboard-visible focus.

## Api contract

```
POST {apiUrl}/public/chat/{subdomain}
{ "sessionId?": string, "message": string,
  "name?": string, "phone?": string, "email?": string }

200 ->
{ "sessionId": string, "reply": string, "qualification": ...,
  "matchedListings": [{ "id", "title", "area", "city", "type", "purpose",
                        "priceAed", "beds", "baths", "status" }],
  "leadId": string | null, "viewing": object | null }
```

The widget normalises partial responses (missing arrays/fields default
safely) and maps HTTP failures to buyer-friendly text: 404 → chat
unavailable, 429 → slow down, 5xx/network → retry. Raw server errors are
never shown.

## Build, serve, test

```bash
npm ci            # or npm install
npm run build     # production build -> dist/widget/browser/
npm start         # dev server with the local demo page (src/index.html)
npm test          # unit tests (Node test runner, no browser needed)
```

Production bundle (measured Dec 12, 2026): single `main.js`,
**161.38 kB raw / 46.95 kB estimated transfer**. Output hashing is off so
the embed URL (`main.js`) is stable across deploys — cache-bust at the CDN
if you need instant updates.

Tests live in `tests/chat-core.test.ts` and cover the framework-free chat
core behind the Angular `ChatService` (mock transport where HttpClient
plugs in): config defaults, endpoint + payload shape, session persistence
and reuse, storage-failure degradation, error mapping, response
normalisation, contact-capture trigger, price formatting. They run on
Node's built-in test runner with TypeScript type stripping — no Karma or
headless browser. The Angular component itself has no unit tests; it is a
thin signal-driven shell over the tested core.

## Honest limits

- One widget instance per page (the custom element is defined once; config
  is page-global).
- No streaming replies, no file/photo upload, no message history across
  browser sessions (sessionStorage scope, by design).
- The viewing card shows the booked time when the api returns
  `scheduledAt`/`startsAt`/`date` (+ optional `time`); otherwise it confirms
  the booking and says the agent will confirm details.
- Bundle is one file with Angular included (~47 kB transfer) — the cost of
  a framework widget; it loads async as a module and never blocks the host
  page's own rendering.
