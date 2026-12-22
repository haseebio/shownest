# Privacy, consent, and retention (draft for pilot)

Status: working draft written before the pilot, per the architecture open
item. This is product copy and operating rules, not legal advice — have it
reviewed against UAE PDPL (Federal Decree-Law No. 45 of 2021) before real
buyer data flows.

## What ShowNest stores about buyers

- Name and phone number (from WhatsApp profile / chat contact fields),
  email when the buyer provides it.
- Qualification answers: intent, budget range, timeline, area, beds.
- Full conversation transcript (web chat and WhatsApp), viewing bookings,
  follow-up schedule, lead score and no-show risk with reasons.
- Nothing else: no location tracking, no device fingerprinting, no sale or
  sharing of buyer data with third parties. AI providers (OpenAI/Gemini)
  process message text only when the agency has configured its own API key.

## Consent wording (implemented)

First WhatsApp reply to a new lead begins with:

> By continuing you agree {agency} may message you about properties. Reply
> STOP to opt out.

- `STOP` (any case) immediately marks the lead lost, sends one confirmation,
  and no further AI replies are sent; later messages are stored only.
- The public web chat asks for name/phone only to arrange viewings; a buyer
  can chat without providing either.

## Retention and deletion rules (operating defaults)

- Leads with no activity for 12 months: delete contact details and
  transcript, keep anonymised counts only.
- A buyer or agency can request deletion at any time; deletion removes the
  lead, qualification, conversations, messages, viewings, follow-ups, and
  the MongoDB archive copy.
- Agency offboarding: export their listings/leads, then delete the tenant
  and all buyer data under it within 30 days.
- Backups rotate within 30 days, so deleted data leaves backups on that
  cycle.

## Before the pilot (checklist)

- [ ] Legal review of this draft against UAE PDPL.
- [ ] Agency-facing privacy notice page linked from the chat page.
- [ ] Deletion runbook tested on staging data (all stores incl. Mongo).
- [ ] Confirm AI provider data-processing terms for the configured key.
