import { getOverview } from "../analytics/repo.js";
import { pool } from "../db/pool.js";

// Agent assistant: deterministic answers over the agent's OWN tenant data.
// Every figure comes from a tenant-scoped query — no LLM, no invented
// numbers. Replies stay short: max 3 sentences, plain words.

export interface AssistantAnswer {
  intent: string;
  reply: string;
}

const HELP =
  "I can answer from your agency data: leads, listings, viewings, and analytics. " +
  'Try "How many leads?", "Upcoming viewings", or "Active listings".';

const UNKNOWN = "I could not tell what you are asking from that. " + HELP;

function aed(n: number): string {
  return `AED ${Math.round(n).toLocaleString("en-US")}`;
}

function dubaiWhen(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

function leadLabel(r: {
  name: string | null;
  phone: string | null;
  email: string | null;
}): string {
  return r.name ?? r.phone ?? r.email ?? "a buyer (name not saved yet)";
}

async function leadsAnswer(
  tenantId: string,
  q: string,
): Promise<AssistantAnswer> {
  if (/\b(human|attention|help|stuck)\b/.test(q)) {
    const res = await pool.query<{ n: string }>(
      "SELECT count(*) AS n FROM leads WHERE tenant_id = $1 AND needs_human",
      [tenantId],
    );
    const n = Number(res.rows[0]?.n ?? 0);
    return {
      intent: "leads_needs_human",
      reply:
        n === 0
          ? "No leads need human attention right now."
          : `${n} lead${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} human attention. Open Leads to take over.`,
    };
  }
  if (/\b(latest|newest|recent|last)\b/.test(q)) {
    const res = await pool.query<{
      name: string | null;
      phone: string | null;
      email: string | null;
      status: string;
      source: string;
      score: number | null;
    }>(
      `SELECT l.name, l.phone, l.email, l.status, l.source, q.score
       FROM leads l
       LEFT JOIN LATERAL (
         SELECT score FROM qualifications
         WHERE lead_id = l.id AND tenant_id = $1
         ORDER BY created_at DESC LIMIT 1
       ) q ON true
       WHERE l.tenant_id = $1
       ORDER BY l.created_at DESC LIMIT 1`,
      [tenantId],
    );
    const r = res.rows[0];
    if (!r) {
      return {
        intent: "leads_latest",
        reply:
          "No leads yet, so there is no latest lead to show. Share your chat link to start getting them.",
      };
    }
    const contact = r.phone ?? r.email;
    const missing = [
      r.score === null ? "not scored yet" : null,
      !contact ? "no contact details saved yet" : null,
    ].filter(Boolean);
    return {
      intent: "leads_latest",
      reply:
        `Latest lead: ${leadLabel(r)}, status ${r.status}, from ${r.source}` +
        `${r.score !== null ? `, score ${r.score}` : ""}.` +
        `${contact && r.name ? ` Contact: ${contact}.` : ""}` +
        `${missing.length ? ` Missing: ${missing.join("; ")}.` : ""}`,
    };
  }
  if (/\b(hot|best|top|score|scored|serious)\b/.test(q)) {
    const res = await pool.query<{
      name: string | null;
      phone: string | null;
      email: string | null;
      score: number;
    }>(
      `SELECT l.name, l.phone, l.email, max(q.score) AS score
       FROM leads l
       JOIN qualifications q ON q.lead_id = l.id AND q.tenant_id = $1
       WHERE l.tenant_id = $1 AND q.score IS NOT NULL
       GROUP BY l.id, l.name, l.phone, l.email
       ORDER BY score DESC LIMIT 3`,
      [tenantId],
    );
    if (res.rows.length === 0) {
      return {
        intent: "leads_top",
        reply:
          "No scored leads yet. Scores appear after buyers answer the chat qualification questions.",
      };
    }
    const list = res.rows.map((r) => `${leadLabel(r)} (${r.score})`).join(", ");
    return { intent: "leads_top", reply: `Top scored leads: ${list}.` };
  }
  const overview = await getOverview(tenantId);
  const byStatus = Object.entries(overview.leadsByStatus)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}`)
    .join(", ");
  return {
    intent: "leads_count",
    reply:
      overview.leadsTotal === 0
        ? "You have no leads yet. Share your chat link to start getting them."
        : `You have ${overview.leadsTotal} lead${overview.leadsTotal === 1 ? "" : "s"}${byStatus ? ` (${byStatus})` : ""}.`,
  };
}

async function listingsAnswer(
  tenantId: string,
  q: string,
): Promise<AssistantAnswer> {
  // Area match against the tenant's own listing areas (never guessed).
  const areas = await pool.query<{ area: string; n: string }>(
    `SELECT area, count(*) AS n FROM listings
     WHERE tenant_id = $1 GROUP BY area`,
    [tenantId],
  );
  // Longest area name wins, and "in Jumeirah Lake Towers" must not match
  // a shorter tenant area "Jumeirah" by substring.
  const areaPhrase = q
    .match(/\b(?:in|near|at)\s+([a-z][a-z' -]{2,40}?)(?:[?.!]|$)/)?.[1]
    ?.trim();
  const hit = [...areas.rows]
    .sort((a, b) => b.area.length - a.area.length)
    .find(
      (r) =>
        q.includes(r.area.toLowerCase()) &&
        (!areaPhrase || areaPhrase === r.area.toLowerCase()),
    );
  if (hit) {
    const res = await pool.query<{
      title: string;
      price_aed: string;
      purpose: string;
      status: string;
    }>(
      `SELECT title, price_aed, purpose, status FROM listings
       WHERE tenant_id = $1 AND lower(area) = lower($2)
       ORDER BY created_at DESC LIMIT 3`,
      [tenantId, hit.area],
    );
    const list = res.rows
      .map(
        (r) =>
          `${r.title} (${aed(Number(r.price_aed))}${r.purpose === "rent" ? "/year" : ""}, ${r.status})`,
      )
      .join("; ");
    return {
      intent: "listings_area",
      reply: `${hit.n} listing${hit.n === "1" ? "" : "s"} in ${hit.area}: ${list}.`,
    };
  }
  const areaAsk = areaPhrase;
  if (areaAsk && !/\b(dubai|total|all)\b/.test(areaAsk)) {
    const known = areas.rows.map((r) => r.area).join(", ");
    return {
      intent: "listings_area_missing",
      reply:
        `You have no listings in ${areaAsk} yet.` +
        `${known ? ` Your listings are in: ${known}.` : " Add a listing from Listings or import a CSV in Settings."}`,
    };
  }
  if (
    /\b(cheapest|lowest)\b/.test(q) ||
    /\b(expensive|highest|priciest)\b/.test(q)
  ) {
    const cheapest = /\b(cheapest|lowest)\b/.test(q);
    const purpose = /\brent/.test(q)
      ? "rent"
      : /\b(buy|sale)/.test(q)
        ? "buy"
        : null;
    const res = await pool.query<{
      title: string;
      area: string;
      price_aed: string;
      purpose: string;
    }>(
      `SELECT title, area, price_aed, purpose FROM listings
       WHERE tenant_id = $1 AND status = 'active'
         AND ($2::text IS NULL OR purpose = $2)
       ORDER BY price_aed ${cheapest ? "ASC" : "DESC"} LIMIT 1`,
      [tenantId, purpose],
    );
    const r = res.rows[0];
    if (!r) {
      return {
        intent: "listings_price",
        reply: purpose
          ? `No active ${purpose} listings yet, so there is no ${cheapest ? "cheapest" : "most expensive"} one to show.`
          : "No active listings yet. Activate one from Listings first.",
      };
    }
    return {
      intent: "listings_price",
      reply: `${cheapest ? "Cheapest" : "Most expensive"} active listing: ${r.title} in ${r.area}, ${aed(Number(r.price_aed))}${r.purpose === "rent" ? " per year" : ""}.`,
    };
  }
  const overview = await getOverview(tenantId);
  const total = Object.values(overview.listingsByStatus).reduce(
    (a, b) => a + b,
    0,
  );
  const byStatus = Object.entries(overview.listingsByStatus)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}`)
    .join(", ");
  if (/\bactive\b/.test(q)) {
    const n = overview.listingsByStatus.active ?? 0;
    return {
      intent: "listings_active",
      reply: `You have ${n} active listing${n === 1 ? "" : "s"} of ${total} total.`,
    };
  }
  if (/\bdraft\b/.test(q)) {
    const n = overview.listingsByStatus.draft ?? 0;
    return {
      intent: "listings_draft",
      reply:
        n === 0
          ? "No draft listings. Everything is published or closed."
          : `${n} draft listing${n === 1 ? "" : "s"} not visible to buyers yet. Activate from Listings.`,
    };
  }
  return {
    intent: "listings_count",
    reply:
      total === 0
        ? "No listings yet. Add one from Listings or import a CSV in Settings."
        : `You have ${total} listing${total === 1 ? "" : "s"} (${byStatus}).`,
  };
}

async function viewingsAnswer(
  tenantId: string,
  q: string,
): Promise<AssistantAnswer> {
  const today = /\btoday\b/.test(q);
  const res = await pool.query<{
    scheduled_at: Date;
    status: string;
    no_show_risk: number | null;
    title: string;
    name: string | null;
    phone: string | null;
    email: string | null;
  }>(
    `SELECT v.scheduled_at, v.status, v.no_show_risk, li.title,
            l.name, l.phone, l.email
     FROM viewings v
     JOIN listings li ON li.id = v.listing_id AND li.tenant_id = $1
     JOIN leads l ON l.id = v.lead_id AND l.tenant_id = $1
     WHERE v.tenant_id = $1
       AND v.status IN ('booked', 'confirmed')
       AND ${
         today
           ? "(v.scheduled_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date"
           : "v.scheduled_at >= now()"
       }
     ORDER BY v.scheduled_at ASC LIMIT 3`,
    [tenantId],
  );
  const countRes = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM viewings
     WHERE tenant_id = $1 AND status IN ('booked', 'confirmed')
       AND ${
         today
           ? "(scheduled_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date"
           : "scheduled_at >= now()"
       }`,
    [tenantId],
  );
  const n = Number(countRes.rows[0]?.n ?? 0);
  if (n === 0) {
    return {
      intent: today ? "viewings_today" : "viewings_upcoming",
      reply: today ? "No viewings today." : "No upcoming viewings booked.",
    };
  }
  const list = res.rows
    .map(
      (r) =>
        `${r.title} with ${leadLabel(r)}, ${dubaiWhen(new Date(r.scheduled_at))} Dubai${r.no_show_risk !== null ? `, ${r.no_show_risk}% no-show risk` : ""}`,
    )
    .join("; ");
  return {
    intent: today ? "viewings_today" : "viewings_upcoming",
    reply: `${n} ${today ? "viewing" : "upcoming viewing"}${n === 1 ? "" : "s"}${today ? " today" : ""}: ${list}.`,
  };
}

async function analyticsAnswer(tenantId: string): Promise<AssistantAnswer> {
  const o = await getOverview(tenantId);
  const pct = Math.round(o.conversionRate * 1000) / 10;
  return {
    intent: "analytics_overview",
    reply:
      `${o.leadsTotal} leads, ${o.viewingsTotal} viewings, ${pct}% conversion. ` +
      `Average lead score: ${o.avgLeadScore === null ? "none yet (no buyer has completed qualification)" : o.avgLeadScore}.`,
  };
}

async function followUpsAnswer(tenantId: string): Promise<AssistantAnswer> {
  const res = await pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM follow_ups WHERE tenant_id = $1 AND status = 'pending'",
    [tenantId],
  );
  const n = Number(res.rows[0]?.n ?? 0);
  return {
    intent: "follow_ups_pending",
    reply:
      n === 0
        ? "No pending follow-up reminders."
        : `${n} follow-up reminder${n === 1 ? "" : "s"} pending. They send automatically.`,
  };
}

export async function answerAssistant(
  tenantId: string,
  message: string,
): Promise<AssistantAnswer> {
  const q = message.toLowerCase().trim();
  if (/\b(hi|hello|hey|help|what can you do)\b/.test(q) && q.length < 40) {
    return { intent: "help", reply: HELP };
  }
  if (/^(how many|show me|what about|and|price|details?)\??$/.test(q)) {
    return {
      intent: "unknown",
      reply:
        "That is missing what you want counted or shown. " +
        'Ask like "How many leads?", "Active listings", or "Upcoming viewings".',
    };
  }
  if (/\b(follow[- ]?up|reminder)s?\b/.test(q)) {
    return followUpsAnswer(tenantId);
  }
  if (/\b(viewing|appointment|booking)s?\b/.test(q)) {
    return viewingsAnswer(tenantId, q);
  }
  if (/\b(lead|buyer|enquir\w*|inquir\w*|contact)s?\b/.test(q)) {
    return leadsAnswer(tenantId, q);
  }
  if (
    /\b(listing|propert\w*|apartment|villa|studio|rent|buy|sale)s?\b/.test(q)
  ) {
    return listingsAnswer(tenantId, q);
  }
  if (/\b(analytic|overview|conversion|performance|summary|stats?)\b/.test(q)) {
    return analyticsAnswer(tenantId);
  }
  // Bare area name with no other keyword still answers from listings.
  const areas = await pool.query<{ area: string }>(
    "SELECT DISTINCT area FROM listings WHERE tenant_id = $1",
    [tenantId],
  );
  if (areas.rows.some((r) => q.includes(r.area.toLowerCase()))) {
    return listingsAnswer(tenantId, q);
  }
  return { intent: "unknown", reply: UNKNOWN };
}
