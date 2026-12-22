"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  LeadStatusBadge,
  NeedsHumanBadge,
  ScoreBadge,
} from "@/components/Badges";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { LEAD_STATUS_LABELS, formatDateTime, sourceLabel } from "@/lib/format";
import { parseApiError } from "@/lib/http";
import { LEAD_STATUSES, type LeadQuery, type LeadStatus } from "@/lib/types";
import { useGetMeQuery, useListLeadsQuery } from "@/store/api";

const PAGE_SIZE = 10;

interface FilterState {
  status: string;
  source: string;
}

const EMPTY_FILTERS: FilterState = { status: "", source: "" };

const filterInputClass =
  "min-h-[44px] w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-ink/40 focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper dark:placeholder:text-paper/40";

export default function LeadsPage() {
  const [draft, setDraft] = useState<FilterState>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterState>(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [origin, setOrigin] = useState("");
  const { data: me } = useGetMeQuery();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const query: LeadQuery = {
    limit: PAGE_SIZE,
    offset,
    ...(applied.status ? { status: applied.status as LeadStatus } : {}),
    ...(applied.source ? { source: applied.source } : {}),
  };

  const { data, isLoading, isFetching, isError, error, refetch } =
    useListLeadsQuery(query);

  const total = data?.total ?? 0;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, total);
  const hasFilters = Object.values(applied).some((value) => value.trim());
  const chatLink =
    me?.user.subdomain && origin ? `${origin}/chat/${me.user.subdomain}` : null;

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setApplied(draft);
    setOffset(0);
  }

  function clearFilters() {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setOffset(0);
  }

  return (
    <div>
      <Eyebrow>Leads</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Your leads
      </h1>
      <p className="mt-2 max-w-2xl text-ink/70 dark:text-paper/70">
        Buyers who chat on your public link land here, qualified and scored, so
        you call the hottest first.
      </p>

      <form
        onSubmit={applyFilters}
        aria-label="Filter leads"
        className="mt-7 rounded-2xl border border-line bg-white p-4 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="filter-lead-status"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Status
            </label>
            <select
              id="filter-lead-status"
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              className={filterInputClass}
            >
              <option value="">All statuses</option>
              {LEAD_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {LEAD_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-lead-source"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Source
            </label>
            <select
              id="filter-lead-source"
              value={draft.source}
              onChange={(e) => setDraft({ ...draft, source: e.target.value })}
              className={filterInputClass}
            >
              <option value="">All sources</option>
              <option value="web">Web chat</option>
              <option value="widget">Widget</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="submit" className={primaryButtonClass}>
            Apply filters
          </button>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className={secondaryButtonClass}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </form>

      <div className="mt-7">
        {isLoading ? (
          <LoadingState label="Loading leads…" />
        ) : isError ? (
          <ErrorState
            message={parseApiError(error).message}
            onRetry={() => void refetch()}
          />
        ) : !data || data.items.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="No leads match these filters"
              message="Try a different status or source, or clear the filters to see every lead."
            >
              <button
                type="button"
                onClick={clearFilters}
                className={secondaryButtonClass}
              >
                Clear filters
              </button>
            </EmptyState>
          ) : (
            <EmptyState
              title="No leads yet"
              message={
                chatLink
                  ? "Leads arrive from your public chat link. Share it wherever buyers find you — every conversation lands here, qualified and scored."
                  : "Leads arrive from your public chat link. Share it wherever buyers find you — every conversation lands here, qualified and scored. Your link is in Settings."
              }
            >
              {chatLink ? (
                <div>
                  <p className="mx-auto max-w-md break-all rounded-xl border border-line bg-white px-4 py-3 font-mono text-sm text-navy dark:border-deep dark:bg-abyss dark:text-paper">
                    {chatLink}
                  </p>
                  <Link
                    href="/dashboard/settings"
                    className={`${secondaryButtonClass} mt-3`}
                  >
                    Copy your chat link
                  </Link>
                </div>
              ) : (
                <Link href="/dashboard/settings" className={primaryButtonClass}>
                  Go to Settings
                </Link>
              )}
            </EmptyState>
          )
        ) : (
          <>
            <p
              className="text-sm tabular-nums text-ink/70 dark:text-paper/70"
              role="status"
            >
              Showing {pageStart}–{pageEnd} of {total} lead
              {total === 1 ? "" : "s"}
              {isFetching ? " · updating…" : ""}
            </p>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white shadow-card dark:border-deep dark:bg-deep/60">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <caption className="sr-only">Your leads</caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink/60 dark:border-deep dark:text-paper/60">
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Lead
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Source
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Score
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Flag
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Created
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((lead) => (
                    <tr
                      key={lead.id}
                      className="border-b border-line/70 transition-colors last:border-0 hover:bg-accent-soft/60 dark:border-deep/70 dark:hover:bg-abyss/60"
                    >
                      <th scope="row" className="px-4 py-3 font-semibold">
                        <Link
                          href={`/dashboard/leads/${lead.id}`}
                          className="inline-flex min-h-[40px] items-center text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
                        >
                          {lead.name ?? "Unknown name"}
                        </Link>
                        <span className="mt-0.5 block text-xs font-normal text-ink/60 dark:text-paper/60">
                          {[lead.phone, lead.email]
                            .filter(Boolean)
                            .join(" · ") || "No contact yet"}
                        </span>
                      </th>
                      <td className="px-4 py-3">{sourceLabel(lead.source)}</td>
                      <td className="px-4 py-3">
                        <LeadStatusBadge status={lead.status} />
                      </td>
                      <td className="px-4 py-3">
                        <ScoreBadge score={lead.score} />
                      </td>
                      <td className="px-4 py-3">
                        {lead.needsHuman ? (
                          <NeedsHumanBadge />
                        ) : (
                          <span className="text-ink/40 dark:text-paper/40">
                            —
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {formatDateTime(lead.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <nav
              aria-label="Leads pages"
              className="mt-5 flex items-center justify-between gap-3"
            >
              <button
                type="button"
                disabled={offset === 0 || isFetching}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className={secondaryButtonClass}
              >
                Previous
              </button>
              <p className="text-sm tabular-nums text-ink/70 dark:text-paper/70">
                Page {Math.floor(offset / PAGE_SIZE) + 1} of{" "}
                {Math.max(1, Math.ceil(total / PAGE_SIZE))}
              </p>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= total || isFetching}
                onClick={() => setOffset(offset + PAGE_SIZE)}
                className={secondaryButtonClass}
              >
                Next
              </button>
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
