# ai-service (FastAPI) — Phase 4 AI brain + data pipeline

The stateless AI brain of ShowNest. The api orchestrates and owns all
database writes; this service never touches the DB. It qualifies buyers
(including viewing-time proposals), embeds text, searches listings
through the api's internal endpoint, scores leads, writes
follow-up/reminder messages, estimates viewing no-show risk, cleans
listing data, computes market stats, and renders the weekly PDF report.
Lead scoring still uses the transparent model — the scikit-learn pipeline
trains only when real outcome data exists (see Lead scoring).

## Endpoints

| Method | Path                            | Body                                                                                                      | Returns                                                                        |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| GET    | `/health`                       | —                                                                                                         | `{status, service, phase: 4, provider}`                                        |
| POST   | `/embed`                        | `{text}`                                                                                                  | `{embedding: number[1536], provider}`                                          |
| POST   | `/search`                       | `{tenantId, query, limit<=20}`                                                                            | `{results, provider, store}`                                                   |
| POST   | `/score`                        | `{intent, budgetMinAed, budgetMaxAed, timeline, area, bedsNeeded, hasContact, matchedCount}`              | `{score: 0-100, reasons[]}`                                                    |
| POST   | `/qualify`                      | `{tenantId, conversation: [{role: buyer\|ai, text}], contact: {name?, phone?, email?}}`                   | `{reply, provider, qualification, score, matchedListingIds, proposedViewing}`  |
| POST   | `/followup`                     | `{step: reminder_24h\|reminder_2h\|followup_next_day, leadName?, listingTitle?, viewingAt?, agencyName?}` | `{message, provider}`                                                          |
| POST   | `/no-show-risk`                 | `{score, timeline?, hasContact, leadAgeHours?, viewingLeadHours?}`                                        | `{risk: 0-100, reasons[]}`                                                     |
| POST   | `/pipeline/clean`               | `{rows: [{title, area, type, purpose, price_aed\|price, beds, baths, description?}]}`                     | `{cleaned: [...], flagged: [{row, reasons[]}]}`                                |
| POST   | `/pipeline/market-stats`        | `{listings: [{area, type, purpose, priceAed}]}`                                                           | `{items: [{area, type, purpose, medianPriceAed, meanPriceAed, listingCount}]}` |
| GET    | `/reports/weekly.pdf?tenantId=` | —                                                                                                         | `application/pdf` weekly report                                                |
| POST   | `/embeddings/upsert`            | `{tenantId, listingId, text}`                                                                             | `{listingId, store, provider, upserted}` (Pinecone mode only)                  |

`qualification` is `{intent: buy|rent|null, budgetMinAed, budgetMaxAed,
timeline, area, bedsNeeded, complete}`. `complete` is true when intent,
budget, area, timeline, and contact (name + phone) are all known.

`proposedViewing` is `{scheduledAt, listingId}` or `null`. `scheduledAt`
is ISO 8601 in Asia/Dubai (`+04:00`); `listingId` is the best matched
listing, or `null` when none matched yet. A viewing is only proposed
once intent + area are known (or a listing matched) — a time mentioned
before that keeps qualifying instead. When proposed, the reply confirms
the time in words ("tomorrow, Thursday 17 December at 5:00 PM") and says
the agent will confirm; it never claims the viewing is booked.

`/search` embeds the query, then calls `POST {API_URL}/internal/search`
with JSON `{tenantId, embedding, limit}` and header `x-internal-key`
(when `INTERNAL_API_KEY` is set), with a timeout. The api owns pgvector
and tenant scoping; results pass through unchanged.

Errors are clean JSON (`{error: {code, message}}`), never stack traces.
Upstream search failure is a 502; inside `/qualify` it degrades honestly —
the reply says live listings could not be checked instead of inventing any.

## Data pipeline, market stats, weekly PDF (Phase 4)

`/pipeline/clean` (`app/pipeline.py`, pure functions) normalizes raw
listing rows: whitespace collapsed; Dubai area aliases resolved with the
same knowledge as extraction ("marina" → "Dubai Marina", "jlt" → "JLT",
"downtown" → "Downtown Dubai"; unknown areas kept as cleaned text);
type/purpose lowercased and validated (flat → apartment, rental → rent,
sale → buy); prices parsed from "90k", "1.5m", "AED 90,000" to positive
int AED; beds/baths integers ≥ 0 (studio → 0); title required, 1–200
chars; exact (title, area, price) duplicates keep the first and flag the
rest with reason "duplicate". Invalid rows return in `flagged` with the
original row and every reason — nothing is silently dropped or guessed.

`/pipeline/market-stats` groups listings by (area, type, purpose) and
returns median (standard statistical median, correct for even counts),
mean, and count, sorted by count descending.

`GET /reports/weekly.pdf?tenantId=` fetches
`GET {API_URL}/internal/analytics/weekly?tenantId=` (x-internal-key,
timeout) and renders Matplotlib charts — leads per day, leads by status,
viewings by status — with title and date range. Only api data is drawn;
empty data renders an honest "no data yet" page; upstream failure is a
clean 502 JSON, never a broken PDF.

## Vector store: pgvector or Pinecone (Phase 4)

`VECTOR_STORE=pgvector` (default): `/search` goes through the api's
internal pgvector endpoint, `store: "pgvector"`.
`VECTOR_STORE=pinecone` with `PINECONE_API_KEY` + `PINECONE_INDEX` set:
`/search` queries Pinecone directly (namespace = tenantId),
`store: "pinecone"`. Pinecone mode without both settings falls back to
pgvector and labels it `pgvector` — never fake.

Embedding write path: the api still owns and stores pgvector embeddings.
Pinecone is populated explicitly via `POST /embeddings/upsert`
`{tenantId, listingId, text}` — the text is embedded here and upserted
with metadata under namespace = tenantId. Without Pinecone configured the
endpoint answers 503 `vector_store_not_configured` instead of pretending
to write. The Pinecone SDK imports lazily, only when configured.

## Providers — honest labelling

Every response's `provider` field names what actually answered:

- **Chat** (`/health`, `/qualify`, `/followup`): `OPENAI_API_KEY` set → LangChain
  `ChatOpenAI` (`OPENAI_MODEL`, default `gpt-4o-mini`), provider `openai`.
  Else `GEMINI_API_KEY` set → LangChain `ChatGoogleGenerativeAI`
  (`GEMINI_MODEL`, default `gemini-2.0-flash`), provider `gemini`. Else the
  deterministic fallback engine, provider `fallback`. If a configured LLM
  fails mid-request, the fallback answers and is labelled `fallback`.
- **Embeddings** (`/embed`, `/search`): OpenAI `text-embedding-3-small`
  (1536-dim) or Gemini embedding with `output_dimensionality=1536`,
  provider `openai`/`gemini`. Without keys — or if the provider errors —
  a local deterministic hashing embedding (1536-dim, normalized) answers,
  provider `local`. Same text always yields the same vector; shared
  vocabulary lands closer in cosine space. It is a demo-grade retriever,
  honestly labelled, not a semantic model.

LangChain imports are lazy: the service runs with no keys at all.

## Qualification logic

Extraction reads buyer turns only; later explicit values override earlier
ones (corrections win). It understands intent (buy/rent), budgets in real
formats (`1.5m`, `AED 1,500,000`, `90k per year`, `80-100k`,
`between 80k and 100k`, `under 120k`, `at least 1 million`), ~50 known
Dubai areas with aliases (Marina, JVC, JLT…) plus free-text areas,
timelines (`asap`, `this month`, `in 3 months`, `next year`), bedrooms
(`2 bed`, `studio` = 0), and contact details in chat.

One question at a time, in order: intent → budget → area → timeline →
beds → contact. Once intent + budget + area are known, listings are
searched (tenant-scoped via the api) and the reply is grounded **only** in
returned listings — exact title, area, price. No matches is said honestly
with an offer to adjust budget or area. Nothing is ever invented.

With an LLM key, LangChain structured output (pydantic schema) extracts
fields over the rule-based state and the LLM writes the reply from the
same grounded context, under a system prompt that forbids inventing
listings or prices.

## Viewing proposals, follow-ups, no-show risk (Phase 3)

Viewing times are extracted deterministically (`app/viewing.py`, stdlib
`zoneinfo`, Asia/Dubai) from buyer turns: "tomorrow at 5pm", "Saturday
11am", "today evening", "next Monday 3:30", explicit dates ("20 December
at 5pm", "20/12 at 5pm" day-first, ISO), dayparts (morning 10:00,
afternoon 15:00, evening 18:00, tonight 19:00). Latest proposal wins. A
day with no time is not a proposal, and a time already past is dropped,
never silently moved. With an LLM key, structured extraction returns the
same field (validated: must parse, be future, within a year) and may
override the deterministic parse; any LLM failure falls back to the
deterministic engine, labelled `fallback`.

`/followup` writes one short WhatsApp message per step: `reminder_24h`,
`reminder_2h`, `followup_next_day` (always ends with "Reply STOP to opt
out."). Viewing times render in Asia/Dubai words. Templates use only
caller-supplied facts; with an LLM key the LLM writes it under the same
contract, and failure falls back to the template, labelled `fallback`.

`/no-show-risk` is a transparent weighted model (weights in
`app/no_show.py`, every point explained in `reasons`): lead-score inverse
40, no contact 20, vague timeline 15, far-future viewing 15, stale lead 10. Monotonic — worse inputs never lower the risk. No accuracy claim:
there is no real no-show outcome data yet.

## Lead scoring

Transparent weighted model, every point explained in `reasons`
(weights sum to 100): intent clarity 15, budget clarity 20 (both bounds;
one bound 14), area specificity 15, timeline urgency 20 (asap 20 …
next year 4), contact 20 (phone 12, name 5, email 3; `/score`'s
`hasContact` counts as the full 20), matched listings up to 10.

`LeadScoringPipeline` (in `app/scoring.py`) wraps a scikit-learn Pipeline
(StandardScaler + LogisticRegression) with `train`/`predict_score` so
Phase 4 can train it on real viewing outcomes. It is deliberately **not**
trained yet — there is no real outcome data, and training on fabricated
data to claim accuracy would be dishonest. Until then the transparent
model is the scorer.

## Environment

| Variable                 | Default                     | Purpose                                              |
| ------------------------ | --------------------------- | ---------------------------------------------------- |
| `API_URL`                | `http://api:4000`           | Api base URL (`http://localhost:4000` for local dev) |
| `INTERNAL_API_KEY`       | —                           | Sent as `x-internal-key` to the api internal search  |
| `OPENAI_API_KEY`         | —                           | Enables OpenAI chat + embeddings                     |
| `GEMINI_API_KEY`         | —                           | Enables Gemini chat + embeddings (if no OpenAI key)  |
| `OPENAI_MODEL`           | `gpt-4o-mini`               | Chat model                                           |
| `GEMINI_MODEL`           | `gemini-2.0-flash`          | Chat model                                           |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small`    | Embedding model                                      |
| `GEMINI_EMBEDDING_MODEL` | `models/text-embedding-004` | Embedding model                                      |
| `API_TIMEOUT_SECONDS`    | `10`                        | Api search/report timeout                            |
| `VECTOR_STORE`           | `pgvector`                  | `pgvector` or `pinecone`                             |
| `PINECONE_API_KEY`       | —                           | Required for Pinecone mode                           |
| `PINECONE_INDEX`         | —                           | Required for Pinecone mode (1536-dim, cosine)        |
| `LLM_TIMEOUT_SECONDS`    | `30`                        | LLM/embedding timeout                                |

No keys in code, ever. Secrets come from the environment only.

## Run it

Docker (from `infra/`): `docker compose up -d ai-service`, then
`curl http://localhost:8000/health` →
`{"status":"ok","service":"ai-service","phase":4,"provider":"fallback"}`
(provider changes with keys configured).

Without Docker:

```bash
pip install -r requirements.txt
API_URL=http://localhost:4000 uvicorn main:app --port 8000
```

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest tests -q
```

95 tests: fallback multi-turn qualification reaching `complete`, budget
format extraction, scoring bounds and reasons, embedding determinism /
dimension / similarity ordering, endpoint contracts via TestClient, api
search with a mocked transport (header, body, clean 502 on upstream
failure), viewing-time extraction against a fixed clock (relative,
weekday, explicit, daypart, past/no-time → null), proposedViewing gating
and reply confirmation, follow-up templates per step with opt-out and
Dubai time rendering, no-show-risk bounds/monotonicity, pipeline cleaning
(aliases, price formats, dedupe, flag reasons), market-stats median
(even/odd), weekly PDF bytes from a mocked api (including empty-data and
upstream-502), and Pinecone fallback labelling plus mocked upsert/search
(no live Pinecone). Tests run with provider keys cleared — they prove the
no-keys demo path.
