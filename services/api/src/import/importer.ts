import mysql from "mysql2/promise";
import { cleanListingRows } from "../ai/client.js";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { refreshListingEmbedding } from "../listings/embedding.js";
import { insertListing } from "../listings/repo.js";
import { createListingSchema } from "../listings/schema.js";
import { HttpError } from "../middleware/errors.js";
import { parseCsv } from "./csv.js";

// Phase 4 legacy listing import.
// Flow: parse CSV -> stage rows (MySQL legacy_listings when MYSQL_URL is
// set, else Postgres legacy_import_rows, labelled honestly) -> ai-service
// POST /pipeline/clean verdicts -> promote clean rows to listings (draft).
// If the ai-service is unavailable, every row is flagged needs_review with
// reason ai_unavailable and nothing is imported.

export const MAX_IMPORT_ROWS = 500;
const REQUIRED_COLUMNS = ["title", "area", "type", "purpose", "price_aed"];
const KNOWN_COLUMNS = [
  ...REQUIRED_COLUMNS,
  "beds",
  "baths",
  "description",
  "city",
  "size_sqft",
];

export interface FlaggedRow {
  row: number;
  reasons: string[];
}

export interface ImportResult {
  staged: number;
  imported: number;
  flagged: FlaggedRow[];
  staging: "mysql" | "postgres-fallback";
}

interface StagedRow {
  rowNumber: number; // 1-based data row (header excluded)
  raw: Record<string, string>;
  stagingId: string | number | null;
}

function parseRows(
  csv: string,
): { rowNumber: number; raw: Record<string, string> }[] {
  const table = parseCsv(csv);
  const header = table[0]?.map((h) => h.trim().toLowerCase());
  if (!header || header.length === 0) {
    throw new HttpError(400, "validation_error", "CSV is empty", {
      csv: ["must include a header row"],
    });
  }
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) {
    throw new HttpError(
      400,
      "validation_error",
      `CSV is missing required columns: ${missing.join(", ")}`,
      { csv: [`missing columns: ${missing.join(", ")}`] },
    );
  }
  const dataRows = table.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(
      400,
      "validation_error",
      `At most ${MAX_IMPORT_ROWS} rows per import`,
      { csv: [`at most ${MAX_IMPORT_ROWS} data rows`] },
    );
  }
  return dataRows.map((cells, i) => {
    const raw: Record<string, string> = {};
    header.forEach((col, j) => {
      if (KNOWN_COLUMNS.includes(col)) raw[col] = (cells[j] ?? "").trim();
    });
    return { rowNumber: i + 1, raw };
  });
}

async function stageInPostgres(
  tenantId: string,
  rows: { rowNumber: number; raw: Record<string, string> }[],
): Promise<StagedRow[]> {
  const staged: StagedRow[] = [];
  for (const row of rows) {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO legacy_import_rows (tenant_id, row_number, raw)
       VALUES ($1, $2, $3::jsonb) RETURNING id`,
      [tenantId, row.rowNumber, JSON.stringify(row.raw)],
    );
    staged.push({ ...row, stagingId: res.rows[0]!.id });
  }
  return staged;
}

async function stageInMysql(
  tenantId: string,
  rows: { rowNumber: number; raw: Record<string, string> }[],
): Promise<StagedRow[]> {
  const conn = await mysql.createConnection(config.MYSQL_URL!);
  try {
    await conn.execute(
      `CREATE TABLE IF NOT EXISTS legacy_listings (
         id BIGINT AUTO_INCREMENT PRIMARY KEY,
         tenant_id VARCHAR(36) NOT NULL,
         row_number INT NOT NULL,
         raw JSON NOT NULL,
         status VARCHAR(32) NOT NULL DEFAULT 'staged',
         reasons JSON NOT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_legacy_tenant_created (tenant_id, created_at)
       )`,
    );
    const staged: StagedRow[] = [];
    for (const row of rows) {
      const [result] = await conn.execute(
        `INSERT INTO legacy_listings (tenant_id, row_number, raw, status, reasons)
         VALUES (?, ?, ?, 'staged', '[]')`,
        [tenantId, row.rowNumber, JSON.stringify(row.raw)],
      );
      staged.push({
        ...row,
        stagingId: (result as { insertId: number }).insertId,
      });
    }
    return staged;
  } finally {
    await conn.end().catch(() => undefined);
  }
}

async function markStaged(
  staging: ImportResult["staging"],
  staged: StagedRow[],
  verdicts: Map<number, { status: string; reasons: string[] }>,
): Promise<void> {
  try {
    if (staging === "mysql") {
      const conn = await mysql.createConnection(config.MYSQL_URL!);
      try {
        for (const row of staged) {
          const v = verdicts.get(row.rowNumber);
          if (!v || row.stagingId === null) continue;
          await conn.execute(
            "UPDATE legacy_listings SET status = ?, reasons = ? WHERE id = ?",
            [v.status, JSON.stringify(v.reasons), row.stagingId],
          );
        }
      } finally {
        await conn.end().catch(() => undefined);
      }
    } else {
      for (const row of staged) {
        const v = verdicts.get(row.rowNumber);
        if (!v || row.stagingId === null) continue;
        await pool.query(
          `UPDATE legacy_import_rows SET status = $1, reasons = $2::jsonb
           WHERE id = $3`,
          [v.status, JSON.stringify(v.reasons), row.stagingId],
        );
      }
    }
  } catch (err) {
    // Staging bookkeeping must not undo a completed import.
    console.error(
      "Legacy import staging status update failed:",
      err instanceof Error ? err.message : err,
    );
  }
}

interface CleanVerdict {
  rowNumber: number;
  clean: boolean;
  reasons: string[];
  fields: Record<string, unknown> | null;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function reasonsOf(rec: Record<string, unknown>): string[] {
  const raw = rec.reasons ?? rec.errors ?? rec.issues;
  if (Array.isArray(raw)) return raw.map((r) => String(r));
  if (typeof rec.reason === "string") return [rec.reason];
  return [];
}

function verdictFrom(
  rec: Record<string, unknown>,
  fallbackRow: number,
): CleanVerdict {
  const nestedRow = asRecord(rec.row);
  const rowRaw =
    rec.rowNumber ?? nestedRow?.row ?? rec.row ?? rec.row_number ?? rec.index;
  const rowNumber =
    typeof rowRaw === "number" && Number.isInteger(rowRaw)
      ? rowRaw
      : fallbackRow;
  const status = typeof rec.status === "string" ? rec.status.toLowerCase() : "";
  const reasons = reasonsOf(rec);
  const fields =
    asRecord(rec.cleaned) ?? asRecord(rec.listing) ?? asRecord(rec.data) ?? rec;
  const clean =
    status === "clean" ||
    status === "ok" ||
    status === "imported" ||
    status === "ready" ||
    (status === "" && reasons.length === 0);
  return { rowNumber, clean, reasons, fields };
}

// Accepts the pipeline's verdict list in its plausible envelopes:
// {rows:[...]}, {items:[...]}, {cleaned:[...], flagged:[...]}, or a bare
// array. Each verdict carries row, status/reasons, and cleaned fields
// (nested under cleaned/listing/data or inline).
function parseCleanResponse(
  data: unknown,
  staged: StagedRow[],
): CleanVerdict[] {
  const byRow = new Map<number, CleanVerdict>();
  const root = asRecord(data);
  const lists: { items: unknown[]; forceClean?: boolean }[] = [];
  if (Array.isArray(data)) lists.push({ items: data });
  else if (root) {
    if (Array.isArray(root.rows)) lists.push({ items: root.rows });
    if (Array.isArray(root.items)) lists.push({ items: root.items });
    if (Array.isArray(root.cleaned))
      lists.push({ items: root.cleaned, forceClean: true });
    if (Array.isArray(root.flagged)) lists.push({ items: root.flagged });
    if (Array.isArray(root.needsReview))
      lists.push({ items: root.needsReview });
    if (Array.isArray(root.needs_review))
      lists.push({ items: root.needs_review });
  }
  if (lists.length === 0) {
    throw new Error("ai-service /pipeline/clean returned an unknown shape");
  }
  for (const list of lists) {
    list.items.forEach((item, i) => {
      const rec = asRecord(item);
      if (!rec) return;
      const verdict = verdictFrom(rec, staged[i]?.rowNumber ?? i + 1);
      if (list.forceClean && verdict.reasons.length === 0) verdict.clean = true;
      byRow.set(verdict.rowNumber, verdict);
    });
  }
  // Rows the pipeline did not mention are flagged, never silently imported.
  return staged.map(
    (row) =>
      byRow.get(row.rowNumber) ?? {
        rowNumber: row.rowNumber,
        clean: false,
        reasons: ["no_verdict_from_pipeline"],
        fields: null,
      },
  );
}

function toListingInput(fields: Record<string, unknown>) {
  const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const str = (v: unknown): string | undefined =>
    typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  const candidate = {
    title: str(fields.title),
    area: str(fields.area),
    city: str(fields.city) ?? "Dubai",
    type: str(fields.type)?.toLowerCase(),
    purpose: str(fields.purpose)?.toLowerCase(),
    priceAed: num(fields.priceAed ?? fields.price_aed),
    beds: num(fields.beds),
    baths: num(fields.baths),
    sizeSqft: num(fields.sizeSqft ?? fields.size_sqft),
    description: str(fields.description) ?? null,
    photos: [],
    status: "draft" as const,
  };
  return createListingSchema.safeParse(candidate);
}

export async function importListings(
  tenantId: string,
  userId: string,
  csv: string,
): Promise<ImportResult> {
  const rows = parseRows(csv);
  const staging: ImportResult["staging"] = config.MYSQL_URL
    ? "mysql"
    : "postgres-fallback";
  let staged: StagedRow[];
  try {
    staged =
      staging === "mysql"
        ? await stageInMysql(tenantId, rows)
        : await stageInPostgres(tenantId, rows);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error("Legacy import staging failed:", err);
    throw new HttpError(
      502,
      "staging_unavailable",
      "Import staging storage is unavailable",
    );
  }

  let verdicts: CleanVerdict[];
  try {
    const data = await cleanListingRows(
      staged.map((r) => ({ row: r.rowNumber, ...r.raw })),
    );
    verdicts = parseCleanResponse(data, staged);
  } catch (err) {
    console.error(
      "ai-service /pipeline/clean unavailable, flagging all rows:",
      err instanceof Error ? err.message : err,
    );
    verdicts = staged.map((r) => ({
      rowNumber: r.rowNumber,
      clean: false,
      reasons: ["ai_unavailable"],
      fields: null,
    }));
  }

  const flagged: FlaggedRow[] = [];
  const marks = new Map<number, { status: string; reasons: string[] }>();
  let imported = 0;
  for (const verdict of verdicts) {
    if (!verdict.clean || !verdict.fields) {
      const reasons =
        verdict.reasons.length > 0 ? verdict.reasons : ["needs_review"];
      flagged.push({ row: verdict.rowNumber, reasons });
      marks.set(verdict.rowNumber, { status: "needs_review", reasons });
      continue;
    }
    const parsed = toListingInput(verdict.fields);
    if (!parsed.success) {
      const reasons = parsed.error.issues.map(
        (i) => `${i.path.join(".") || "row"}: ${i.message}`,
      );
      flagged.push({ row: verdict.rowNumber, reasons });
      marks.set(verdict.rowNumber, { status: "needs_review", reasons });
      continue;
    }
    try {
      const listing = await insertListing(tenantId, userId, parsed.data);
      refreshListingEmbedding(listing);
      imported += 1;
      marks.set(verdict.rowNumber, { status: "imported", reasons: [] });
    } catch (err) {
      console.error(
        `Legacy import row ${verdict.rowNumber} insert failed:`,
        err instanceof Error ? err.message : err,
      );
      flagged.push({ row: verdict.rowNumber, reasons: ["insert_failed"] });
      marks.set(verdict.rowNumber, {
        status: "needs_review",
        reasons: ["insert_failed"],
      });
    }
  }
  await markStaged(staging, staged, marks);
  return { staged: staged.length, imported, flagged, staging };
}
