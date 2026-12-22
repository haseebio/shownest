# Automations (n8n)

`whatsapp-triage.json` is an optional n8n layer between Meta and the
ShowNest api. Import it in n8n (Workflows → Import from file), activate it,
and point the Meta webhook at the n8n production webhook URL instead of the
api directly.

What it does: receives the Meta webhook, extracts the message for triage
logging, forwards the untouched payload to `POST /webhooks/whatsapp` on the
api (signature verification, dedupe, qualification, booking all happen
there), and acks Meta with 200.

What it deliberately does not do: reply to buyers, classify with an LLM, or
store anything. Cheap GPT-4o-mini triage classification can be added as a
node between Extract and Forward once an OpenAI credential exists in n8n —
the api remains the only place that answers buyers, so behaviour is
identical with or without this layer. Direct Meta → api webhooks work
without n8n at all; use this only when you want the triage/logging surface.

Env: `SHOWNEST_API_URL` (default `http://api:4000` inside compose).
