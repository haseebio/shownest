import {
  LEAD_STATUS_LABELS,
  STATUS_LABELS,
  VIEWING_STATUS_LABELS,
} from "@/lib/format";
import type { LeadStatus, ListingStatus, ViewingStatus } from "@/lib/types";

const STATUS_CLASSES: Record<ListingStatus, string> = {
  draft: "bg-line text-ink dark:bg-deep dark:text-paper",
  active:
    "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
  paused:
    "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  sold: "bg-navy text-paper dark:bg-paper dark:text-navy",
  rented:
    "bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-200",
};

export function StatusBadge({ status }: { status: ListingStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASSES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span className="inline-block rounded-full border border-brass px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-brass-ink">
      Demo
    </span>
  );
}

const LEAD_STATUS_CLASSES: Record<LeadStatus, string> = {
  new: "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200",
  qualifying:
    "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  qualified:
    "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
  booked: "bg-navy text-paper dark:bg-paper dark:text-navy",
  lost: "bg-line text-ink dark:bg-deep dark:text-paper",
};

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEAD_STATUS_CLASSES[status]}`}
    >
      {LEAD_STATUS_LABELS[status]}
    </span>
  );
}

/** Lead score with colour bands: 70+ hot, 40–69 warm, under 40 cold. */
export function ScoreBadge({ score }: { score: number | null }) {
  if (score == null) {
    return (
      <span className="inline-block rounded-full bg-line px-2.5 py-0.5 text-xs font-semibold text-ink/60 dark:bg-deep dark:text-paper/60">
        —
      </span>
    );
  }
  const band =
    score >= 70
      ? {
          label: "Hot",
          classes:
            "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
        }
      : score >= 40
        ? {
            label: "Warm",
            classes:
              "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
          }
        : {
            label: "Cold",
            classes: "bg-line text-ink dark:bg-deep dark:text-paper",
          };
  return (
    <span
      title={`Lead score ${score} (${band.label.toLowerCase()})`}
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${band.classes}`}
    >
      {score} · {band.label}
    </span>
  );
}

export function NeedsHumanBadge() {
  return (
    <span className="inline-block rounded-full border border-red-400 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-red-700 dark:border-red-500 dark:text-red-300">
      Needs human
    </span>
  );
}

const VIEWING_STATUS_CLASSES: Record<ViewingStatus, string> = {
  booked: "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200",
  confirmed:
    "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
  completed: "bg-navy text-paper dark:bg-paper dark:text-navy",
  no_show: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200",
  cancelled: "bg-line text-ink dark:bg-deep dark:text-paper",
};

export function ViewingStatusBadge({ status }: { status: ViewingStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${VIEWING_STATUS_CLASSES[status]}`}
    >
      {VIEWING_STATUS_LABELS[status]}
    </span>
  );
}

/**
 * No-show risk bands: 70%+ high, 40–69% medium, under 40% low.
 * Renders nothing when the viewing has not been scored yet.
 */
export function NoShowRiskBadge({ risk }: { risk: number | null }) {
  if (risk == null || Number.isNaN(risk)) return null;
  // Accept both 0–1 probabilities and 0–100 percentages from the api.
  const probability = risk > 1 ? risk / 100 : risk;
  const percent = Math.round(Math.min(Math.max(probability, 0), 1) * 100);
  const band =
    percent >= 70
      ? {
          label: "High no-show risk",
          classes:
            "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200",
        }
      : percent >= 40
        ? {
            label: "Medium no-show risk",
            classes:
              "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
          }
        : {
            label: "Low no-show risk",
            classes:
              "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200",
          };
  return (
    <span
      title={`${band.label}: ${percent}%`}
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${band.classes}`}
    >
      {percent}% no-show risk
    </span>
  );
}
