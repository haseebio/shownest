"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use } from "react";
import ListingForm from "@/components/ListingForm";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
} from "@/components/States";
import { parseApiError } from "@/lib/http";
import type { ListingInput } from "@/lib/types";
import { useGetListingQuery, useUpdateListingMutation } from "@/store/api";
import { useUiStore } from "@/store/ui";

export default function EditListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const pushToast = useUiStore((state) => state.pushToast);
  const { data, isLoading, isError, error, refetch } = useGetListingQuery(id);
  const [updateListing] = useUpdateListingMutation();

  async function onSubmit(input: ListingInput) {
    await updateListing({ id, body: input }).unwrap();
    pushToast("Listing saved.");
    router.push(`/dashboard/listings/${id}`);
  }

  if (isLoading) {
    return (
      <div className="max-w-3xl">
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
      <div className="max-w-3xl">
        <Eyebrow>Listings</Eyebrow>
        <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
          Edit listing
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
          ) : parsed.status === 403 ? (
            <EmptyState
              title="You cannot edit this listing"
              message="Agents can only edit their own listings. Ask the listing owner or an admin to make changes."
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

  return (
    <div className="max-w-3xl">
      <Eyebrow>Listings</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Edit listing
      </h1>
      <p className="mt-2 text-ink/70 dark:text-paper/70">
        {data.listing.title}
      </p>
      <div className="mt-8 rounded-2xl border border-line bg-white p-5 dark:border-deep dark:bg-deep/60 sm:p-7">
        <ListingForm
          initial={data.listing}
          submitLabel="Save changes"
          onSubmit={onSubmit}
        />
      </div>
      <p className="mt-5 text-sm">
        <Link
          href={`/dashboard/listings/${id}`}
          className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          Back to listing
        </Link>
      </p>
    </div>
  );
}
