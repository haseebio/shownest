import { fetchWithReauth, type AuthedFetchStore } from "@/store/api";
import type { ImportListingsResponse, MediaUploadResponse } from "./types";

/**
 * Phase 4 calls that go through raw fetch (multipart + CSV import) instead
 * of RTK Query. Failures throw an RTK-shaped { status, data } object so the
 * existing parseApiError() renders them like every other api error.
 */
async function readJsonOrThrow<T>(res: Response): Promise<T> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON body: surface the status with a generic message below.
  }
  if (!res.ok) {
    throw {
      status: res.status,
      data:
        data && typeof data === "object"
          ? data
          : {
              error: "request_failed",
              message: `Request failed (${res.status}).`,
            },
    };
  }
  return data as T;
}

/** Upload one listing photo; returns the stored URL to append to photos. */
export async function uploadListingPhoto(
  store: AuthedFetchStore,
  file: File,
): Promise<MediaUploadResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetchWithReauth(store, "/media/upload", {
    method: "POST",
    body: form,
  });
  return readJsonOrThrow<MediaUploadResponse>(res);
}

/** Send legacy listings CSV text for staging + import. */
export async function importListingsCsv(
  store: AuthedFetchStore,
  csv: string,
): Promise<ImportListingsResponse> {
  const res = await fetchWithReauth(store, "/import/listings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ csv }),
  });
  return readJsonOrThrow<ImportListingsResponse>(res);
}
