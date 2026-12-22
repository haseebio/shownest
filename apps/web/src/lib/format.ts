import type {
  LeadStatus,
  Listing,
  ListingStatus,
  ListingType,
  Purpose,
  ViewingStatus,
} from "./types";

const aed = new Intl.NumberFormat("en-AE", { maximumFractionDigits: 0 });

/** Dubai convention: rent prices are yearly. Buy prices are the full price. */
export function formatPrice(listing: Pick<Listing, "priceAed" | "purpose">) {
  const amount = `AED ${aed.format(listing.priceAed)}`;
  return listing.purpose === "rent" ? `${amount} / year` : amount;
}

export function isDemoListing(title: string) {
  return title.startsWith("DEMO —");
}

export const TYPE_LABELS: Record<ListingType, string> = {
  apartment: "Apartment",
  villa: "Villa",
  townhouse: "Townhouse",
  office: "Office",
};

export const PURPOSE_LABELS: Record<Purpose, string> = {
  buy: "Buy",
  rent: "Rent",
};

export const STATUS_LABELS: Record<ListingStatus, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  sold: "Sold",
  rented: "Rented",
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  qualifying: "Qualifying",
  qualified: "Qualified",
  booked: "Booked",
  lost: "Lost",
};

const SOURCE_LABELS: Record<string, string> = {
  web: "Web chat",
  widget: "Widget",
  whatsapp: "WhatsApp",
  manual: "Manual",
  website: "Website",
};

export function sourceLabel(source: string) {
  return SOURCE_LABELS[source] ?? capitalize(source);
}

export function capitalize(value: string) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/** "AED 1,000,000 – 1,500,000", "Up to AED X", "From AED X", or "Not set". */
export function formatBudgetRange(
  min: number | null,
  max: number | null,
): string {
  if (min != null && max != null)
    return `AED ${aed.format(min)} – ${aed.format(max)}`;
  if (max != null) return `Up to AED ${aed.format(max)}`;
  if (min != null) return `From AED ${aed.format(min)}`;
  return "Not set";
}

const dateTime = new Intl.DateTimeFormat("en-AE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatDateTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTime.format(date);
}

export const VIEWING_STATUS_LABELS: Record<ViewingStatus, string> = {
  booked: "Booked",
  confirmed: "Confirmed",
  completed: "Completed",
  no_show: "No-show",
  cancelled: "Cancelled",
};

const dubaiDateTime = new Intl.DateTimeFormat("en-AE", {
  timeZone: "Asia/Dubai",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Viewing times are always shown in Dubai time, wherever the agent is. */
export function formatDubaiDateTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : `${dubaiDateTime.format(date)} (Dubai)`;
}
