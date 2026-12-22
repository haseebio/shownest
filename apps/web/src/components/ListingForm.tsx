"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { SelectField, TextAreaField, TextField } from "@/components/Field";
import { IconSwap } from "@/components/motion-primitives";
import { primaryButtonClass, secondaryButtonClass } from "@/components/States";
import { PURPOSE_LABELS, STATUS_LABELS, TYPE_LABELS } from "@/lib/format";
import { parseApiError } from "@/lib/http";
import { uploadListingPhoto } from "@/lib/phase4";
import { useAppStore } from "@/store";
import {
  LISTING_TYPES,
  PURPOSES,
  STATUSES,
  type Listing,
  type ListingInput,
  type ListingStatus,
  type ListingType,
  type Purpose,
} from "@/lib/types";

interface FormValues {
  title: string;
  area: string;
  city: string;
  type: ListingType;
  purpose: Purpose;
  priceAed: string;
  beds: string;
  baths: string;
  sizeSqft: string;
  description: string;
  photos: string;
  status: ListingStatus;
}

function initialValues(listing?: Listing): FormValues {
  return {
    title: listing?.title ?? "",
    area: listing?.area ?? "",
    city: listing?.city ?? "Dubai",
    type: listing?.type ?? "apartment",
    purpose: listing?.purpose ?? "rent",
    priceAed: listing ? String(listing.priceAed) : "",
    beds: listing?.beds != null ? String(listing.beds) : "",
    baths: listing?.baths != null ? String(listing.baths) : "",
    sizeSqft: listing?.sizeSqft != null ? String(listing.sizeSqft) : "",
    description: listing?.description ?? "",
    photos: listing?.photos.join("\n") ?? "",
    status: listing?.status ?? "draft",
  };
}

function parseOptionalInt(
  value: string,
  label: string,
  min: number,
  errors: Record<string, string>,
  field: string,
): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min) {
    errors[field] =
      min > 0
        ? `${label} must be a whole number of at least ${min}.`
        : `${label} must be a whole number of 0 or more.`;
    return null;
  }
  return parsed;
}

/** Client validation mirrors the api rules; the server stays the truth. */
function validate(values: FormValues): {
  errors: Record<string, string>;
  input: ListingInput | null;
} {
  const errors: Record<string, string> = {};

  const title = values.title.trim();
  if (!title)
    errors.title = "Give the listing a title, e.g. Palm Courtyard Villa.";
  else if (title.length > 200)
    errors.title = "Title must be 200 characters or fewer.";

  const area = values.area.trim();
  if (!area) errors.area = "Enter the area, e.g. Jumeirah.";
  else if (area.length > 100)
    errors.area = "Area must be 100 characters or fewer.";

  const city = values.city.trim();
  if (!city) errors.city = "Enter the city, e.g. Dubai.";
  else if (city.length > 100)
    errors.city = "City must be 100 characters or fewer.";

  const price = Number(values.priceAed.trim());
  if (!values.priceAed.trim())
    errors.priceAed = "Enter the price in AED, e.g. 85000.";
  else if (!Number.isInteger(price) || price <= 0)
    errors.priceAed =
      "Price must be a whole AED amount above 0 — no commas or decimals.";

  const beds = parseOptionalInt(values.beds, "Beds", 0, errors, "beds");
  const baths = parseOptionalInt(values.baths, "Baths", 0, errors, "baths");
  const sizeSqft = parseOptionalInt(
    values.sizeSqft,
    "Size",
    1,
    errors,
    "sizeSqft",
  );

  const description = values.description.trim();
  if (description.length > 5000)
    errors.description = "Description must be 5000 characters or fewer.";

  const photos = values.photos
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (photos.length > 20) {
    errors.photos = "At most 20 photo URLs.";
  } else if (
    photos.some((url) => {
      try {
        const parsed = new URL(url);
        return parsed.protocol !== "http:" && parsed.protocol !== "https:";
      } catch {
        return true;
      }
    })
  ) {
    errors.photos = "Every photo must be a valid http:// or https:// URL.";
  }

  if (Object.keys(errors).length > 0) return { errors, input: null };

  return {
    errors,
    input: {
      title,
      area,
      city,
      type: values.type,
      purpose: values.purpose,
      priceAed: price,
      beds,
      baths,
      sizeSqft,
      description: description ? description : null,
      photos,
      status: values.status,
    },
  };
}

const MAX_PHOTOS = 20;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function ListingForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: Listing;
  submitLabel: string;
  /** Throw the RTK Query error on failure; field errors are mapped here. */
  onSubmit: (input: ListingInput) => Promise<void>;
}) {
  const [values, setValues] = useState<FormValues>(() =>
    initialValues(initial),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const store = useAppStore();

  const photoUrls = values.photos
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  function removePhoto(index: number) {
    const next = photoUrls.filter((_, i) => i !== index);
    set("photos", next.join("\n"));
  }

  async function onFilesChosen(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    setUploadError(null);

    if (photoUrls.length + files.length > MAX_PHOTOS) {
      setUploadError(
        `At most ${MAX_PHOTOS} photos per listing — you already have ${photoUrls.length}.`,
      );
      return;
    }
    for (const file of files) {
      if (!PHOTO_TYPES.includes(file.type)) {
        setUploadError(
          `"${file.name}" is not a JPEG, PNG, or WebP image. Convert it and try again.`,
        );
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setUploadError(
          `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 5 MB per photo.`,
        );
        return;
      }
    }

    setUploading(true);
    const uploaded: string[] = [];
    try {
      for (const file of files) {
        const result = await uploadListingPhoto(store, file);
        uploaded.push(result.url);
      }
    } catch (error) {
      setUploadError(
        uploaded.length > 0
          ? `${uploaded.length} photo(s) uploaded, then one failed: ${parseApiError(error).message}`
          : parseApiError(error).message,
      );
    } finally {
      if (uploaded.length > 0) {
        set("photos", [...photoUrls, ...uploaded].join("\n"));
      }
      setUploading(false);
    }
  }

  function set<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const { errors, input } = validate(values);
    setFieldErrors(errors);
    setFormError(null);
    if (!input) return;

    setPending(true);
    try {
      await onSubmit(input);
    } catch (error) {
      const parsed = parseApiError(error);
      const mapped: Record<string, string> = {};
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        mapped[field] = messages.join(" ");
      }
      setFieldErrors(mapped);
      // 403/404/429 and friends land here with the api's own message.
      if (Object.keys(mapped).length === 0) setFormError(parsed.formError);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
        >
          {formError}
        </p>
      ) : null}

      <TextField
        id="listing-title"
        label="Title"
        type="text"
        required
        maxLength={200}
        value={values.title}
        onChange={(e) => set("title", e.target.value)}
        error={fieldErrors.title}
        placeholder="Palm Courtyard Villa"
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          id="listing-area"
          label="Area"
          type="text"
          required
          maxLength={100}
          value={values.area}
          onChange={(e) => set("area", e.target.value)}
          error={fieldErrors.area}
          placeholder="Jumeirah"
        />
        <TextField
          id="listing-city"
          label="City"
          type="text"
          required
          maxLength={100}
          value={values.city}
          onChange={(e) => set("city", e.target.value)}
          error={fieldErrors.city}
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <SelectField
          id="listing-type"
          label="Type"
          value={values.type}
          onChange={(e) => set("type", e.target.value as ListingType)}
          error={fieldErrors.type}
        >
          {LISTING_TYPES.map((type) => (
            <option key={type} value={type}>
              {TYPE_LABELS[type]}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="listing-purpose"
          label="Purpose"
          value={values.purpose}
          onChange={(e) => set("purpose", e.target.value as Purpose)}
          error={fieldErrors.purpose}
        >
          {PURPOSES.map((purpose) => (
            <option key={purpose} value={purpose}>
              {PURPOSE_LABELS[purpose]}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="listing-status"
          label="Status"
          value={values.status}
          onChange={(e) => set("status", e.target.value as ListingStatus)}
          error={fieldErrors.status}
        >
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </SelectField>
      </div>

      <TextField
        id="listing-price"
        label={
          values.purpose === "rent" ? "Price (AED per year)" : "Price (AED)"
        }
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        required
        value={values.priceAed}
        onChange={(e) => set("priceAed", e.target.value)}
        error={fieldErrors.priceAed}
        hint={
          values.purpose === "rent"
            ? "Dubai rent is quoted yearly — enter the full year amount, whole AED, no commas."
            : "Whole AED amount, no commas or decimals."
        }
      />

      <div className="grid gap-5 sm:grid-cols-3">
        <TextField
          id="listing-beds"
          label="Beds (optional)"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={values.beds}
          onChange={(e) => set("beds", e.target.value)}
          error={fieldErrors.beds}
        />
        <TextField
          id="listing-baths"
          label="Baths (optional)"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={values.baths}
          onChange={(e) => set("baths", e.target.value)}
          error={fieldErrors.baths}
        />
        <TextField
          id="listing-size"
          label="Size sqft (optional)"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={values.sizeSqft}
          onChange={(e) => set("sizeSqft", e.target.value)}
          error={fieldErrors.sizeSqft}
        />
      </div>

      <TextAreaField
        id="listing-description"
        label="Description (optional)"
        rows={5}
        maxLength={5000}
        value={values.description}
        onChange={(e) => set("description", e.target.value)}
        error={fieldErrors.description}
      />

      <div>
        <p className="mb-1.5 text-sm font-semibold text-navy dark:text-paper">
          Photos (optional)
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={uploading}
            aria-describedby="listing-photo-hint"
            onClick={() => fileInputRef.current?.click()}
            className={secondaryButtonClass}
          >
            <IconSwap iconKey={uploading ? "loading" : "idle"}>
              {uploading ? (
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
                  <path d="M12 16V5m0 0-5 5m5-5 5 5" />
                  <path d="M4 20h16" />
                </svg>
              )}
            </IconSwap>
            {uploading ? "Uploading…" : "Upload photos"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            aria-label="Upload listing photos, JPEG PNG or WebP, up to 5 MB each"
            onChange={onFilesChosen}
          />
          <p
            id="listing-photo-hint"
            className="text-sm text-ink/60 dark:text-paper/60"
          >
            {uploading
              ? "Uploading your photos — the button unlocks when they finish. "
              : ""}
            JPEG, PNG, or WebP, up to 5 MB each, {MAX_PHOTOS} max. Uploaded
            photos are added to the URL list below.
          </p>
        </div>
        {uploadError ? (
          <p
            role="alert"
            className="mt-2 text-sm font-medium text-red-700 dark:text-red-300"
          >
            {uploadError}
          </p>
        ) : null}
        {photoUrls.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-3" aria-label="Listing photos">
            {photoUrls.map((url, index) => (
              <li key={`${url}-${index}`} className="relative">
                {/* Agent-supplied URLs on arbitrary hosts: plain img, no optimizer. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Listing photo ${index + 1}`}
                  className="h-20 w-28 rounded-xl border border-line object-cover shadow-card dark:border-deep"
                  loading="lazy"
                />
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  aria-label={`Remove photo ${index + 1}`}
                  className="absolute -right-2 -top-2 flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-paper transition duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-navy shadow-card"
                  >
                    ×
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <TextAreaField
        id="listing-photos"
        label="Photo URLs (optional)"
        rows={4}
        value={values.photos}
        onChange={(e) => set("photos", e.target.value)}
        error={fieldErrors.photos}
        hint="One http(s) URL per line, up to 20. Uploads above land here too — edit freely."
        placeholder={
          "https://example.com/photo-1.jpg\nhttps://example.com/photo-2.jpg"
        }
      />

      <button
        type="submit"
        disabled={pending || uploading}
        aria-describedby={
          pending || uploading ? "listing-save-hint" : undefined
        }
        className={`${primaryButtonClass} min-h-[52px] w-full px-7 py-3.5 text-center sm:w-auto`}
      >
        <IconSwap iconKey={pending || uploading ? "loading" : "idle"}>
          {pending || uploading ? (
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
              <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
            </svg>
          )}
        </IconSwap>
        {pending ? "Saving…" : uploading ? "Uploading photos…" : submitLabel}
      </button>
      {pending || uploading ? (
        <p
          id="listing-save-hint"
          role="status"
          className="text-sm text-ink/60 dark:text-paper/60"
        >
          {uploading
            ? "Save unlocks once your photos finish uploading."
            : "Saving your listing — one moment."}
        </p>
      ) : null}
    </form>
  );
}
