// Fallback message templates, used when the ai-service is unreachable or
// returns nothing usable. Agency-agnostic on purpose: the worker does not
// know (and must not invent) agency branding.

function formatViewingTime(viewingAt) {
  if (!viewingAt) return "";
  const date = new Date(viewingAt);
  if (Number.isNaN(date.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return ` (${formatted} Dubai time)`;
}

export function renderTemplate(
  step,
  { leadName, listingTitle, viewingAt } = {},
) {
  const name = leadName?.trim() ? leadName.trim() : "there";
  const listing = listingTitle?.trim() ? ` of ${listingTitle.trim()}` : "";
  const when = formatViewingTime(viewingAt);

  switch (step) {
    case "reminder_24h":
      return (
        `Hi ${name}, a friendly reminder about your viewing${listing} ` +
        `tomorrow${when}. Reply here if you need to reschedule.`
      );
    case "reminder_2h":
      return (
        `Hi ${name}, your viewing${listing} is coming up in about 2 hours${when}. ` +
        `See you there — reply here if anything changes.`
      );
    case "followup_next_day":
      return (
        `Hi ${name}, thanks for viewing${listing} yesterday. What did you think? ` +
        `Reply here and I can help with next steps or similar options. ` +
        `Reply STOP to opt out.`
      );
    default:
      return (
        `Hi ${name}, following up on your property enquiry${listing}. ` +
        `Reply here and I will be happy to help.`
      );
  }
}
