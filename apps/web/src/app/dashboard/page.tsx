"use client";

import Link from "next/link";
import {
  EmptyState,
  Eyebrow,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { CountUp } from "@/components/motion-primitives";
import { STATUS_LABELS, formatDubaiDateTime } from "@/lib/format";
import { STATUSES, type ListingStatus } from "@/lib/types";
import {
  useListLeadsQuery,
  useListListingsQuery,
  useListViewingsQuery,
} from "@/store/api";
import { useAppSelector } from "@/store";

function CountCard({
  label,
  value,
  note,
}: {
  label: string;
  /** null = still loading, renders "…". */
  value: number | null;
  note?: string;
}) {
  return (
    <article className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
        {label}
      </p>
      <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-navy dark:text-paper">
        {value === null ? "…" : <CountUp value={value} />}
      </p>
      {note ? (
        <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">{note}</p>
      ) : null}
    </article>
  );
}

function StatusCountCard({ status }: { status: ListingStatus }) {
  const { data, isLoading, isError, refetch } = useListListingsQuery({
    status,
    limit: 1,
    offset: 0,
  });
  return (
    <article className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
        {STATUS_LABELS[status]}
      </p>
      {isLoading ? (
        <p
          role="status"
          className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-ink/30 dark:text-paper/30"
        >
          …
        </p>
      ) : isError ? (
        <div className="mt-2">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            Could not load
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-1 inline-flex min-h-[40px] items-center text-sm font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
          >
            Try again
          </button>
        </div>
      ) : (
        <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-navy dark:text-paper">
          <CountUp value={data?.total ?? 0} />
        </p>
      )}
    </article>
  );
}

function LeadsCountCard() {
  const { data, isLoading, isError, refetch } = useListLeadsQuery({
    limit: 1,
    offset: 0,
  });
  return (
    <article className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
        Leads
      </p>
      {isLoading ? (
        <p
          role="status"
          className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-ink/30 dark:text-paper/30"
        >
          …
        </p>
      ) : isError ? (
        <div className="mt-2">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            Could not load
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-1 inline-flex min-h-[40px] items-center text-sm font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
          >
            Try again
          </button>
        </div>
      ) : (
        <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-navy dark:text-paper">
          <CountUp value={data?.total ?? 0} />
        </p>
      )}
      <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">
        From your public chat link, qualified and scored.{" "}
        <Link
          href="/dashboard/leads"
          className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          View leads
        </Link>
      </p>
    </article>
  );
}

function ViewingsCountCard() {
  const booked = useListViewingsQuery({
    status: "booked",
    limit: 100,
    offset: 0,
  });
  const confirmed = useListViewingsQuery({
    status: "confirmed",
    limit: 100,
    offset: 0,
  });
  const isLoading = booked.isLoading || confirmed.isLoading;
  const isError = booked.isError || confirmed.isError;
  const now = Date.now();
  const upcoming = [
    ...(booked.data?.items ?? []),
    ...(confirmed.data?.items ?? []),
  ]
    .filter((viewing) => new Date(viewing.scheduledAt).getTime() >= now)
    .sort(
      (a, b) =>
        new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );
  const next = upcoming[0];

  return (
    <article className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-ink">
        Upcoming viewings
      </p>
      {isLoading ? (
        <p
          role="status"
          className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-ink/30 dark:text-paper/30"
        >
          …
        </p>
      ) : isError ? (
        <div className="mt-2">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            Could not load
          </p>
          <button
            type="button"
            onClick={() => {
              void booked.refetch();
              void confirmed.refetch();
            }}
            className="mt-1 inline-flex min-h-[40px] items-center text-sm font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
          >
            Try again
          </button>
        </div>
      ) : (
        <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight text-navy dark:text-paper">
          <CountUp value={upcoming.length} />
        </p>
      )}
      <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">
        {next
          ? `Next: ${next.listingTitle ?? "Listing"} with ${next.leadName ?? "a lead"} · ${formatDubaiDateTime(next.scheduledAt)}. `
          : "No upcoming viewings booked yet. "}
        <Link
          href="/dashboard/viewings"
          className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          View viewings
        </Link>
      </p>
    </article>
  );
}

export default function DashboardPage() {
  const user = useAppSelector((state) => state.auth.user);
  const totalQuery = useListListingsQuery({ limit: 1, offset: 0 });
  const total = totalQuery.data?.total;

  return (
    <div>
      <Eyebrow>Dashboard</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        {user ? `Hello, ${user.name}` : "Hello"}
      </h1>
      <p className="mt-2 max-w-2xl text-ink/70 dark:text-paper/70">
        Your listings, buyer chat, leads, and viewings are live. New leads and
        bookings appear here in real time.
      </p>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/dashboard/listings/new" className={primaryButtonClass}>
          Add listing
        </Link>
        <Link
          href="/dashboard/listings"
          className={secondaryButtonClass}
        >
          View listings
        </Link>
      </div>

      {totalQuery.isError ? (
        <div
          role="alert"
          className="mt-8 rounded-2xl border border-red-200 bg-red-50 px-5 py-6 dark:border-red-900/50 dark:bg-red-950/30"
        >
          <p className="font-semibold text-red-900 dark:text-red-200">
            Could not load your listing counts
          </p>
          <p className="mt-1 text-sm text-red-800 dark:text-red-300">
            The api may be unreachable. Your listings are safe — try again.
          </p>
          <button
            type="button"
            onClick={() => void totalQuery.refetch()}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white transition duration-150 hover:bg-red-800 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
          >
            Try again
          </button>
        </div>
      ) : total === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="Add your first listing"
            message="Your dashboard counts come from real listings. Add one to get started — it takes a minute."
          >
            <Link href="/dashboard/listings/new" className={primaryButtonClass}>
              Add your first listing
            </Link>
          </EmptyState>
        </div>
      ) : null}

      <section aria-label="Listing counts" className="mt-8">
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Listings
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <CountCard label="Total" value={total ?? null} />
          {STATUSES.map((status) => (
            <StatusCountCard key={status} status={status} />
          ))}
        </div>
      </section>

      <section aria-label="Pipeline" className="mt-10">
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Pipeline
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <LeadsCountCard />
          <ViewingsCountCard />
        </div>
      </section>
    </div>
  );
}
