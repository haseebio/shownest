"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useRef, useState } from "react";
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
  TYPE_LABELS,
  formatPrice,
  isDemoListing,
} from "@/lib/format";
import { parseApiError } from "@/lib/http";
import { useDeleteListingMutation, useGetListingQuery } from "@/store/api";
import { useUiStore } from "@/store/ui";

export default function ListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const pushToast = useUiStore((state) => state.pushToast);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(new Set());
  const { data, isLoading, isError, error, refetch } = useGetListingQuery(id);
  const [deleteListing, { isLoading: deleting }] = useDeleteListingMutation();

  async function onDelete() {
    setDeleteError(null);
    try {
      await deleteListing(id).unwrap();
      dialogRef.current?.close();
      pushToast("Listing deleted.");
      router.push("/dashboard/listings");
    } catch (err) {
      const parsed = parseApiError(err);
      setDeleteError(
        parsed.status === 403
          ? "You can only delete your own listings. Ask the listing owner or an admin."
          : parsed.message,
      );
    }
  }

  if (isLoading) {
    return (
      <div>
        <Eyebrow>Listings</Eyebrow>
        <div className="mt-6">
          <LoadingState label="Loading listing…" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    const parsed = parseApiError(error);
    return (
      <div>
        <Eyebrow>Listings</Eyebrow>
        <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
          Listing
        </h1>
        <div className="mt-8">
          {parsed.status === 404 ? (
            <EmptyState
              title="Listing not found"
              message="This listing does not exist in your agency, or it was deleted."
            >
              <Link href="/dashboard/listings" className={primaryButtonClass}>
                Back to listings
              </Link>
            </EmptyState>
          ) : (
            <ErrorState
              message={parsed.message}
              onRetry={() => void refetch()}
            />
          )}
        </div>
      </div>
    );
  }

  const listing = data.listing;
  const facts: Array<[string, string]> = [
    ["Area", `${listing.area}, ${listing.city}`],
    ["Type", TYPE_LABELS[listing.type]],
    ["Purpose", PURPOSE_LABELS[listing.purpose]],
    ["Price", formatPrice(listing)],
    ["Beds", listing.beds != null ? String(listing.beds) : "Not set"],
    ["Baths", listing.baths != null ? String(listing.baths) : "Not set"],
    [
      "Size",
      listing.sizeSqft != null
        ? `${listing.sizeSqft.toLocaleString("en-AE")} sqft`
        : "Not set",
    ],
  ];

  return (
    <div className="max-w-4xl">
      <Eyebrow>Listings</Eyebrow>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold text-navy dark:text-paper">
          {listing.title}
        </h1>
        <StatusBadge status={listing.status} />
        {isDemoListing(listing.title) ? <DemoBadge /> : null}
        <Link
          href={`/dashboard/listings/${listing.id}/edit`}
          className={`${primaryButtonClass} ml-auto`}
        >
          Edit listing
        </Link>
      </div>
      <p className="mt-2 text-xl font-semibold tabular-nums tracking-tight text-ink dark:text-paper">
        {formatPrice(listing)}
      </p>

      {listing.photos.length > 0 ? (
        <ul
          className="mt-7 grid gap-4 sm:grid-cols-2"
          aria-label="Listing photos"
        >
          {listing.photos.map((photo, index) => (
            <li
              key={`${photo}-${index}`}
              className="overflow-hidden rounded-2xl border border-line bg-white shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
            >
              {failedPhotos.has(photo) ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 px-4 text-center">
                  <p className="text-sm font-semibold text-ink/70 dark:text-paper/70">
                    Photo could not be loaded
                  </p>
                  <Link
                    href={`/dashboard/listings/${listing.id}/edit`}
                    className="inline-flex min-h-[40px] items-center text-sm font-semibold text-accent-ink underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
                  >
                    Replace it in Edit listing
                  </Link>
                </div>
              ) : (
                // Agent-supplied photo URLs: plain img, no optimizer allowlist.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo}
                  alt={`${listing.title} photo ${index + 1}`}
                  loading="lazy"
                  onError={() =>
                    setFailedPhotos((prev) => new Set(prev).add(photo))
                  }
                  className="aspect-[4/3] w-full object-cover"
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-7 flex aspect-[16/6] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-white/60 px-4 text-center shadow-card dark:border-deep dark:bg-deep/40">
          <p className="font-semibold text-ink/70 dark:text-paper/70">
            No photos yet
          </p>
          <Link
            href={`/dashboard/listings/${listing.id}/edit`}
            className="inline-flex min-h-[40px] items-center text-sm font-semibold text-accent-ink underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
          >
            Add photos in Edit listing
          </Link>
        </div>
      )}

      <section
        aria-label="Listing details"
        className="mt-7 rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <dl className="grid gap-4 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm font-semibold text-ink/60 dark:text-paper/60">
                {label}
              </dt>
              <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {listing.description ? (
          <div className="mt-6 border-t border-line pt-5 dark:border-deep">
            <h2 className="text-sm font-semibold text-ink/60 dark:text-paper/60">
              Description
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-ink/85 dark:text-paper/85">
              {listing.description}
            </p>
          </div>
        ) : null}
      </section>

      <div className="mt-7 flex flex-wrap gap-3">
        <Link
          href={`/dashboard/listings/${listing.id}/edit`}
          className={primaryButtonClass}
        >
          Edit listing
        </Link>
        <button
          type="button"
          onClick={() => dialogRef.current?.showModal()}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-red-300 bg-white px-5 py-2.5 text-sm font-semibold text-red-700 transition duration-150 hover:bg-red-50 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-red-900/60 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-950/30"
        >
          Delete listing
        </button>
        <Link href="/dashboard/listings" className={secondaryButtonClass}>
          Back to listings
        </Link>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="delete-listing-title"
        className="w-[calc(100vw-2rem)] max-w-md rounded-2xl border border-line bg-paper p-0 text-ink shadow-panel backdrop:bg-abyss/70 backdrop:backdrop-blur-[2px] dark:border-deep dark:bg-abyss dark:text-paper"
      >
        <div className="p-6">
          <h2
            id="delete-listing-title"
            className="text-xl font-bold text-navy dark:text-paper"
          >
            Delete this listing?
          </h2>
          <p className="mt-2 text-sm text-ink/75 dark:text-paper/75">
            “{listing.title}” will be permanently deleted. This cannot be
            undone.
          </p>
          {deleteError ? (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
            >
              {deleteError}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className={secondaryButtonClass}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={deleting}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white transition duration-150 hover:bg-red-800 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
