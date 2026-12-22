"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import ListingForm from "@/components/ListingForm";
import { Eyebrow } from "@/components/States";
import type { ListingInput } from "@/lib/types";
import { useCreateListingMutation } from "@/store/api";
import { useUiStore } from "@/store/ui";

export default function NewListingPage() {
  const router = useRouter();
  const pushToast = useUiStore((state) => state.pushToast);
  const [createListing] = useCreateListingMutation();

  async function onSubmit(input: ListingInput) {
    const { listing } = await createListing(input).unwrap();
    pushToast("Listing created.");
    router.push(`/dashboard/listings/${listing.id}`);
  }

  return (
    <div className="max-w-3xl">
      <Eyebrow>Listings</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Add a listing
      </h1>
      <p className="mt-2 text-ink/70 dark:text-paper/70">
        Rent prices are yearly in Dubai. Save as draft if you are not ready to
        go active.
      </p>
      <div className="mt-8 rounded-2xl border border-line bg-white p-5 dark:border-deep dark:bg-deep/60 sm:p-7">
        <ListingForm submitLabel="Create listing" onSubmit={onSubmit} />
      </div>
      <p className="mt-5 text-sm">
        <Link
          href="/dashboard/listings"
          className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          Back to listings
        </Link>
      </p>
    </div>
  );
}
