"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { DemoBadge, StatusBadge } from "@/components/Badges";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import {
  PURPOSE_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  formatPrice,
  isDemoListing,
} from "@/lib/format";
import { parseApiError } from "@/lib/http";
import {
  LISTING_TYPES,
  PURPOSES,
  STATUSES,
  type ListingQuery,
  type ListingStatus,
  type ListingType,
  type Purpose,
} from "@/lib/types";
import { useListListingsQuery, useUpdateListingMutation } from "@/store/api";
import { useUiStore } from "@/store/ui";

const PAGE_SIZE = 10;

interface FilterState {
  area: string;
  type: string;
  purpose: string;
  status: string;
  minPrice: string;
  maxPrice: string;
}

const EMPTY_FILTERS: FilterState = {
  area: "",
  type: "",
  purpose: "",
  status: "",
  minPrice: "",
  maxPrice: "",
};

const filterInputClass =
  "min-h-[44px] w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-ink/40 focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper dark:placeholder:text-paper/40";

export default function ListingsPage() {
  const [draft, setDraft] = useState<FilterState>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterState>(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);

  const query: ListingQuery = {
    limit: PAGE_SIZE,
    offset,
    ...(applied.area.trim() ? { area: applied.area.trim() } : {}),
    ...(applied.type ? { type: applied.type as ListingType } : {}),
    ...(applied.purpose ? { purpose: applied.purpose as Purpose } : {}),
    ...(applied.status ? { status: applied.status as ListingStatus } : {}),
    ...(applied.minPrice.trim() &&
    Number.isInteger(Number(applied.minPrice)) &&
    Number(applied.minPrice) > 0
      ? { minPrice: Number(applied.minPrice) }
      : {}),
    ...(applied.maxPrice.trim() &&
    Number.isInteger(Number(applied.maxPrice)) &&
    Number(applied.maxPrice) > 0
      ? { maxPrice: Number(applied.maxPrice) }
      : {}),
  };

  const { data, isLoading, isFetching, isError, error, refetch } =
    useListListingsQuery(query);
  const [updateListing] = useUpdateListingMutation();
  const pushToast = useUiStore((state) => state.pushToast);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  async function toggleStatus(id: string, status: ListingStatus) {
    const next = status === "active" ? "draft" : "active";
    setTogglingId(id);
    try {
      await updateListing({ id, body: { status: next } }).unwrap();
      pushToast(
        next === "active"
          ? "Listing is now active."
          : "Listing moved to draft.",
      );
    } catch (err) {
      pushToast(parseApiError(err).message);
    } finally {
      setTogglingId(null);
    }
  }

  const total = data?.total ?? 0;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, total);
  const hasFilters = Object.values(applied).some((value) => value.trim());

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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Listings</Eyebrow>
          <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
            Your listings
          </h1>
        </div>
        <Link href="/dashboard/listings/new" className={primaryButtonClass}>
          Add listing
        </Link>
      </div>

      <form
        onSubmit={applyFilters}
        aria-label="Filter listings"
        className="mt-7 rounded-2xl border border-line bg-white p-4 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="filter-area"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Area
            </label>
            <input
              id="filter-area"
              type="text"
              value={draft.area}
              onChange={(e) => setDraft({ ...draft, area: e.target.value })}
              placeholder="Jumeirah"
              className={filterInputClass}
            />
          </div>
          <div>
            <label
              htmlFor="filter-type"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Type
            </label>
            <select
              id="filter-type"
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value })}
              className={filterInputClass}
            >
              <option value="">All types</option>
              {LISTING_TYPES.map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-purpose"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Purpose
            </label>
            <select
              id="filter-purpose"
              value={draft.purpose}
              onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
              className={filterInputClass}
            >
              <option value="">Buy and rent</option>
              {PURPOSES.map((purpose) => (
                <option key={purpose} value={purpose}>
                  {PURPOSE_LABELS[purpose]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-status"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Status
            </label>
            <select
              id="filter-status"
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              className={filterInputClass}
            >
              <option value="">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-min-price"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Min price (AED)
            </label>
            <input
              id="filter-min-price"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={draft.minPrice}
              onChange={(e) => setDraft({ ...draft, minPrice: e.target.value })}
              className={filterInputClass}
            />
          </div>
          <div>
            <label
              htmlFor="filter-max-price"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Max price (AED)
            </label>
            <input
              id="filter-max-price"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={draft.maxPrice}
              onChange={(e) => setDraft({ ...draft, maxPrice: e.target.value })}
              className={filterInputClass}
            />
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
          <LoadingState label="Loading listings…" />
        ) : isError ? (
          <ErrorState
            message={parseApiError(error).message}
            onRetry={() => void refetch()}
          />
        ) : !data || data.items.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="No listings match these filters"
              message="Try a wider area or price range, or clear the filters to see everything."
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
              title="Add your first listing"
              message="You have no listings yet. Add one and it will appear here and in your dashboard counts."
            >
              <Link
                href="/dashboard/listings/new"
                className={primaryButtonClass}
              >
                Add your first listing
              </Link>
            </EmptyState>
          )
        ) : (
          <>
            <p
              className="text-sm tabular-nums text-ink/70 dark:text-paper/70"
              role="status"
            >
              Showing {pageStart}–{pageEnd} of {total} listing
              {total === 1 ? "" : "s"}
              {isFetching ? " · updating…" : ""}
            </p>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white shadow-card dark:border-deep dark:bg-deep/60">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <caption className="sr-only">Your listings</caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink/60 dark:border-deep dark:text-paper/60">
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Listing
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Area
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Type
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Purpose
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Price
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((listing) => (
                    <tr
                      key={listing.id}
                      className="border-b border-line/70 transition-colors last:border-0 hover:bg-accent-soft/60 dark:border-deep/70 dark:hover:bg-abyss/60"
                    >
                      <th scope="row" className="px-4 py-3 font-semibold">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/dashboard/listings/${listing.id}`}
                            className="inline-flex min-h-[40px] items-center text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
                          >
                            {listing.title}
                          </Link>
                          {isDemoListing(listing.title) ? <DemoBadge /> : null}
                        </span>
                      </th>
                      <td className="px-4 py-3">
                        {listing.area}, {listing.city}
                      </td>
                      <td className="px-4 py-3">{TYPE_LABELS[listing.type]}</td>
                      <td className="px-4 py-3">
                        {PURPOSE_LABELS[listing.purpose]}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">
                        {formatPrice(listing)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={listing.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/dashboard/listings/${listing.id}/edit`}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-gradient-to-r from-accent to-accent-deep px-3.5 py-1.5 text-xs font-bold text-white shadow-card transition duration-150 hover:brightness-110 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
                          >
                            Edit
                          </Link>
                          <Link
                            href={`/dashboard/listings/${listing.id}`}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-line px-3.5 py-1.5 text-xs font-semibold text-ink transition duration-150 hover:border-accent-ink hover:bg-paper active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-deep dark:text-paper dark:hover:bg-abyss"
                          >
                            View
                          </Link>
                          {listing.status === "active" ||
                          listing.status === "draft" ? (
                            <button
                              type="button"
                              disabled={togglingId === listing.id}
                              onClick={() =>
                                void toggleStatus(listing.id, listing.status)
                              }
                              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-line px-3.5 py-1.5 text-xs font-semibold text-ink transition duration-150 hover:border-accent-ink hover:bg-paper active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:cursor-not-allowed disabled:opacity-60 dark:border-deep dark:text-paper dark:hover:bg-abyss"
                            >
                              {togglingId === listing.id
                                ? "Saving…"
                                : listing.status === "active"
                                  ? "Set draft"
                                  : "Activate"}
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <nav
              aria-label="Listings pages"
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
