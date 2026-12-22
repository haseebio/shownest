import { embed } from "../ai/client.js";
import { pool } from "../db/pool.js";
import type { ListingRow } from "./repo.js";

// Listing embedding lifecycle. The text below is what RAG search matches
// buyer intent against, so it carries every searchable fact about the
// listing in plain words.
export function listingEmbeddingText(r: ListingRow): string {
  const parts = [
    r.title,
    `${r.type} for ${r.purpose}`,
    `${r.area}, ${r.city}`,
    `AED ${r.price_aed}${r.purpose === "rent" ? " per year" : ""}`,
  ];
  if (r.beds !== null) parts.push(`${r.beds} bedrooms`);
  if (r.baths !== null) parts.push(`${r.baths} bathrooms`);
  if (r.size_sqft !== null) parts.push(`${r.size_sqft} sqft`);
  if (r.description) parts.push(r.description);
  return parts.join(". ");
}

export function vectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

export async function storeEmbedding(
  listingId: string,
  embedding: number[],
): Promise<boolean> {
  const res = await pool.query(
    "UPDATE listings SET embedding = $1::vector WHERE id = $2",
    [vectorLiteral(embedding), listingId],
  );
  return (res.rowCount ?? 0) > 0;
}

// Fire-and-forget after a listing write. Failure only logs and leaves the
// embedding NULL — the backfill endpoint covers it. Never fail the listing
// request because the ai-service is down.
export function refreshListingEmbedding(row: ListingRow): void {
  void (async () => {
    try {
      const embedding = await embed(listingEmbeddingText(row));
      await storeEmbedding(row.id, embedding);
    } catch (err) {
      console.error(
        `Embedding refresh failed for listing ${row.id} (backfill will cover it):`,
        err instanceof Error ? err.message : err,
      );
    }
  })();
}
