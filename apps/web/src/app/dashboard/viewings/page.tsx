"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { NoShowRiskBadge, ViewingStatusBadge } from "@/components/Badges";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { AnimatePresence, motion } from "motion/react";
import { EXIT_TRANSITION, IconSwap } from "@/components/motion-primitives";
import {
  VIEWING_STATUS_LABELS,
  capitalize,
  formatDateTime,
  formatDubaiDateTime,
} from "@/lib/format";
import { parseApiError } from "@/lib/http";
import {
  VIEWING_STATUSES,
  type Viewing,
  type ViewingStatus,
} from "@/lib/types";
import {
  useCreateViewingMutation,
  useListFollowUpsQuery,
  useListLeadsQuery,
  useListListingsQuery,
  useListViewingsQuery,
  useUpdateViewingStatusMutation,
} from "@/store/api";
import { useUiStore } from "@/store/ui";

const inputClass =
  "min-h-[44px] w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper";

const actionButtonClass =
  "inline-flex min-h-[40px] items-center justify-center rounded-lg border border-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink shadow-card transition duration-150 hover:border-accent-ink active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:cursor-not-allowed disabled:opacity-60 dark:border-deep dark:bg-abyss dark:text-paper";

function ViewingCard({ viewing }: { viewing: Viewing }) {
  const pushToast = useUiStore((state) => state.pushToast);
  const [updateStatus, { isLoading: saving }] =
    useUpdateViewingStatusMutation();
  const [actionError, setActionError] = useState<string | null>(null);

  async function onAction(status: ViewingStatus) {
    setActionError(null);
    try {
      await updateStatus({ id: viewing.id, status }).unwrap();
      pushToast(`Viewing marked ${VIEWING_STATUS_LABELS[status]}.`);
    } catch (err) {
      setActionError(parseApiError(err).message);
    }
  }

  const open = viewing.status === "booked" || viewing.status === "confirmed";

  return (
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98, transition: EXIT_TRANSITION }}
      transition={{ type: "spring", stiffness: 500, damping: 42 }}
      className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-navy dark:text-paper">
            {viewing.listingTitle ?? "Listing"}
          </h3>
          <p className="mt-0.5 text-sm text-ink/70 dark:text-paper/70">
            {viewing.leadName ? (
              <Link
                href={`/dashboard/leads/${viewing.leadId}`}
                className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
              >
                {viewing.leadName}
              </Link>
            ) : (
              "Unknown lead"
            )}
          </p>
          <p className="mt-1 text-sm font-medium tabular-nums text-ink dark:text-paper">
            {formatDubaiDateTime(viewing.scheduledAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewingStatusBadge status={viewing.status} />
          <NoShowRiskBadge risk={viewing.noShowRisk} />
        </div>
      </div>

      {open ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {viewing.status === "booked" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onAction("confirmed")}
              className={actionButtonClass}
            >
              Confirm
            </button>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => void onAction("completed")}
            className={actionButtonClass}
          >
            Complete
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onAction("no_show")}
            className={actionButtonClass}
          >
            No-show
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onAction("cancelled")}
            className={actionButtonClass}
          >
            Cancel
          </button>
        </div>
      ) : null}
      {actionError ? (
        <p
          role="alert"
          className="mt-3 text-sm font-medium text-red-700 dark:text-red-300"
        >
          {actionError}
        </p>
      ) : null}
    </motion.article>
  );
}

function BookingForm({
  initialLeadId,
  initialListingId,
}: {
  initialLeadId: string;
  initialListingId: string;
}) {
  const pushToast = useUiStore((state) => state.pushToast);
  const leadsQuery = useListLeadsQuery({ limit: 100, offset: 0 });
  const listingsQuery = useListListingsQuery({ limit: 100, offset: 0 });
  const [createViewing, { isLoading: saving }] = useCreateViewingMutation();
  const [leadId, setLeadId] = useState(initialLeadId);
  const [listingId, setListingId] = useState(initialListingId);
  const [scheduledAt, setScheduledAt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (initialLeadId) setLeadId(initialLeadId);
  }, [initialLeadId]);
  useEffect(() => {
    if (initialListingId) setListingId(initialListingId);
  }, [initialListingId]);

  const leads = leadsQuery.data?.items ?? [];
  const listings = (listingsQuery.data?.items ?? []).filter(
    (listing) => listing.status !== "sold" && listing.status !== "rented",
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!leadId || !listingId || !scheduledAt) {
      setFormError("Pick a lead, a listing, and a date and time.");
      return;
    }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime())) {
      setFormError("That date and time is not valid.");
      return;
    }
    try {
      await createViewing({
        leadId,
        listingId,
        scheduledAt: when.toISOString(),
      }).unwrap();
      pushToast("Viewing booked.");
      setScheduledAt("");
    } catch (err) {
      setFormError(parseApiError(err).formError);
    }
  }

  return (
    <section
      id="book-viewing"
      aria-label="Book a viewing manually"
      className="rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
    >
      <h2 className="text-lg font-bold text-navy dark:text-paper">
        Book a viewing
      </h2>
      <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
        Bookings also arrive automatically when a qualified buyer picks a time
        in chat or on WhatsApp. Use this form to book one yourself.
      </p>
      <form
        onSubmit={onSubmit}
        className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div>
          <label
            htmlFor="booking-lead"
            className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
          >
            Lead
          </label>
          <select
            id="booking-lead"
            value={leadId}
            onChange={(e) => setLeadId(e.target.value)}
            className={inputClass}
            required
          >
            <option value="">Choose a lead</option>
            {leads.map((lead) => (
              <option key={lead.id} value={lead.id}>
                {lead.name ?? lead.phone ?? lead.email ?? "Unknown lead"}
              </option>
            ))}
          </select>
          {leadsQuery.isError ? (
            <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
              Could not load leads.
            </p>
          ) : leads.length === 0 && !leadsQuery.isLoading ? (
            <p className="mt-1 text-xs text-ink/60 dark:text-paper/60">
              No leads yet — share your chat link first.
            </p>
          ) : null}
        </div>
        <div>
          <label
            htmlFor="booking-listing"
            className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
          >
            Listing
          </label>
          <select
            id="booking-listing"
            value={listingId}
            onChange={(e) => setListingId(e.target.value)}
            className={inputClass}
            required
          >
            <option value="">Choose a listing</option>
            {listings.map((listing) => (
              <option key={listing.id} value={listing.id}>
                {listing.title} · {listing.area}
              </option>
            ))}
          </select>
          {listingsQuery.isError ? (
            <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
              Could not load listings.
            </p>
          ) : null}
        </div>
        <div>
          <label
            htmlFor="booking-when"
            className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
          >
            Date and time
          </label>
          <input
            id="booking-when"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className={inputClass}
            required
          />
          <p className="mt-1 text-xs text-ink/60 dark:text-paper/60">
            Entered in your local time; shown in Dubai time.
          </p>
        </div>
        <div className="flex items-start sm:pt-6">
          <button
            type="submit"
            disabled={saving}
            className={primaryButtonClass}
          >
            <IconSwap iconKey={saving ? "loading" : "idle"}>
              {saving ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="h-5 w-5 animate-spin motion-reduce:animate-none"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    className="opacity-30"
                  />
                  <path
                    d="M21 12a9 9 0 0 0-9-9"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-5 w-5"
                >
                  <path d="M4 12h15m-6-7 7 7-7 7" />
                </svg>
              )}
            </IconSwap>
            {saving ? "Booking…" : "Book viewing"}
          </button>
        </div>
      </form>
      {formError ? (
        <p
          role="alert"
          className="mt-3 text-sm font-medium text-red-700 dark:text-red-300"
        >
          {formError}
        </p>
      ) : null}
    </section>
  );
}

function FollowUpsSection() {
  const { data, isLoading, isError, error, refetch } = useListFollowUpsQuery({
    limit: 10,
    offset: 0,
  });

  return (
    <section aria-label="Follow-ups" className="mt-10">
      <h2 className="text-lg font-bold text-navy dark:text-paper">
        Follow-ups
      </h2>
      <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
        Automated reminder and follow-up messages for your leads.
      </p>
      <div className="mt-4">
        {isLoading ? (
          <LoadingState label="Loading follow-ups…" />
        ) : isError ? (
          <ErrorState
            message={parseApiError(error).message}
            onRetry={() => void refetch()}
          />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No follow-ups yet"
            message="When a viewing is booked, reminders and follow-ups are scheduled here automatically. Book one and the first follow-up appears here."
          >
            <a href="#book-viewing" className={secondaryButtonClass}>
              Book a viewing
            </a>
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-white shadow-card dark:divide-deep dark:border-deep dark:bg-deep/60">
            {data.items.map((followUp) => (
              <li
                key={followUp.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm transition-colors hover:bg-accent-soft/60 dark:hover:bg-abyss/60"
              >
                <div>
                  <p className="font-semibold text-navy dark:text-paper">
                    {followUp.leadName ?? "Unknown lead"} ·{" "}
                    {capitalize(followUp.channel)} step {followUp.step}
                  </p>
                  <p className="text-ink/60 dark:text-paper/60">
                    {followUp.sentAt
                      ? `Sent ${formatDateTime(followUp.sentAt)}`
                      : `Scheduled ${formatDubaiDateTime(followUp.scheduledAt)}`}
                    {followUp.note ? ` · ${followUp.note}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-line px-2.5 py-0.5 text-xs font-semibold text-ink dark:bg-deep dark:text-paper">
                  {capitalize(followUp.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ViewingsContent() {
  const searchParams = useSearchParams();
  const initialLeadId = searchParams.get("leadId") ?? "";
  const initialListingId = searchParams.get("listingId") ?? "";
  const [statusFilter, setStatusFilter] = useState<ViewingStatus | "">("");

  const { data, isLoading, isFetching, isError, error, refetch } =
    useListViewingsQuery({
      limit: 100,
      offset: 0,
      ...(statusFilter ? { status: statusFilter } : {}),
    });

  const { upcoming, past } = useMemo(() => {
    const items = data?.items ?? [];
    const now = Date.now();
    const isUpcoming = (viewing: Viewing) =>
      (viewing.status === "booked" || viewing.status === "confirmed") &&
      new Date(viewing.scheduledAt).getTime() >= now;
    return {
      upcoming: items
        .filter(isUpcoming)
        .sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        ),
      past: items
        .filter((viewing) => !isUpcoming(viewing))
        .sort(
          (a, b) =>
            new Date(b.scheduledAt).getTime() -
            new Date(a.scheduledAt).getTime(),
        ),
    };
  }, [data]);

  return (
    <div>
      <Eyebrow>Viewings</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Viewings
      </h1>
      <p className="mt-2 max-w-2xl text-ink/70 dark:text-paper/70">
        Bookings from chat and WhatsApp qualification land here live, with
        reminders, follow-ups, and a no-show risk score on each one.
      </p>

      <div className="mt-8">
        <BookingForm
          initialLeadId={initialLeadId}
          initialListingId={initialListingId}
        />
      </div>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Your viewings
          {data ? (
            <span className="ml-2 text-sm font-medium tabular-nums text-ink/60 dark:text-paper/60">
              {data.total} total
              {data.total > data.items.length
                ? ` · showing first ${data.items.length}`
                : ""}
            </span>
          ) : null}
        </h2>
        <div>
          <label
            htmlFor="viewing-status-filter"
            className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
          >
            Status
          </label>
          <select
            id="viewing-status-filter"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as ViewingStatus | "")
            }
            className={`${inputClass} w-auto`}
          >
            <option value="">All statuses</option>
            {VIEWING_STATUSES.map((status) => (
              <option key={status} value={status}>
                {VIEWING_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4" aria-busy={isFetching}>
        {isLoading ? (
          <LoadingState label="Loading viewings…" />
        ) : isError ? (
          <ErrorState
            message={parseApiError(error).message}
            onRetry={() => void refetch()}
          />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title={
              statusFilter
                ? `No ${VIEWING_STATUS_LABELS[statusFilter].toLowerCase()} viewings`
                : "No viewings yet"
            }
            message="When a qualified buyer books through your chat link or WhatsApp, the viewing appears here automatically — or book one manually above."
          >
            {statusFilter ? (
              <button
                type="button"
                onClick={() => setStatusFilter("")}
                className={secondaryButtonClass}
              >
                Show all viewings
              </button>
            ) : (
              <a href="#book-viewing" className={primaryButtonClass}>
                Book a viewing
              </a>
            )}
          </EmptyState>
        ) : (
          <div className="space-y-8">
            {upcoming.length > 0 ? (
              <section aria-label="Upcoming viewings">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
                  Upcoming ({upcoming.length})
                </h3>
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  <AnimatePresence initial={false}>
                    {upcoming.map((viewing) => (
                      <ViewingCard key={viewing.id} viewing={viewing} />
                    ))}
                  </AnimatePresence>
                </div>
              </section>
            ) : null}
            {past.length > 0 ? (
              <section aria-label="Past and closed viewings">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
                  Past &amp; closed ({past.length})
                </h3>
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  <AnimatePresence initial={false}>
                    {past.map((viewing) => (
                      <ViewingCard key={viewing.id} viewing={viewing} />
                    ))}
                  </AnimatePresence>
                </div>
              </section>
            ) : null}
          </div>
        )}
      </div>

      <FollowUpsSection />
    </div>
  );
}

export default function ViewingsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading viewings…" />}>
      <ViewingsContent />
    </Suspense>
  );
}
