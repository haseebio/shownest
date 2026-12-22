"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ErrorState,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { IconSwap, SuccessPulse } from "@/components/motion-primitives";
import { AI_URL } from "@/lib/config";
import { formatDateTime } from "@/lib/format";
import { parseApiError } from "@/lib/http";
import { importListingsCsv } from "@/lib/phase4";
import type { ImportListingsResponse } from "@/lib/types";
import { useAppDispatch, useAppStore } from "@/store";
import { api, useGetAuditLogQuery, useGetMeQuery } from "@/store/api";
import { useUiStore } from "@/store/ui";

const sectionClass =
  "mt-6 max-w-xl rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60";
const headingClass = "text-lg font-bold text-navy dark:text-paper";
const bodyClass = "mt-2 text-sm text-ink/70 dark:text-paper/70";

/** Weekly PDF report served by the ai-service (Phase 4). */
export function WeeklyReportSection() {
  const { data } = useGetMeQuery();
  const tenantId = data?.user.tenantId;
  const reportUrl =
    AI_URL && tenantId
      ? `${AI_URL.replace(/\/$/, "")}/reports/weekly.pdf?tenantId=${encodeURIComponent(tenantId)}`
      : null;

  return (
    <section aria-label="Weekly report" className={sectionClass}>
      <h2 className={headingClass}>Weekly report</h2>
      <p className={bodyClass}>
        A PDF summary of your week — leads, viewings, conversion, and market
        medians — generated from your own data.
      </p>
      <div className="mt-4">
        {reportUrl ? (
          <a
            href={reportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={primaryButtonClass}
          >
            Download weekly report (PDF)
          </a>
        ) : (
          <>
            <button type="button" disabled className={primaryButtonClass}>
              Download weekly report (PDF)
            </button>
            <p className="mt-2 text-sm text-ink/60 dark:text-paper/60">
              {AI_URL
                ? "Loading your account details…"
                : "Not available yet: the report service address (NEXT_PUBLIC_AI_URL) is not configured for this deployment."}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

const SAMPLE_HEADER =
  "title,area,city,type,purpose,price_aed,beds,baths,size_sqft,description,status";

/** Legacy listings import: paste CSV or pick a .csv file (Phase 4). */
export function LegacyImportSection() {
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const pushToast = useUiStore((state) => state.pushToast);
  const [csv, setCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportListingsResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setCsv(await file.text());
      setImportError(null);
      setResult(null);
    } catch {
      setImportError("Could not read that file. Paste the CSV text instead.");
    }
  }

  async function onImport(event: FormEvent) {
    event.preventDefault();
    setImportError(null);
    setResult(null);
    if (!csv.trim()) {
      setImportError("Paste your CSV or choose a .csv file first.");
      return;
    }
    setImporting(true);
    try {
      const response = await importListingsCsv(store, csv);
      setResult(response);
      // Imported listings must show up everywhere without a manual refresh.
      dispatch(api.util.invalidateTags(["Listing", "Analytics"]));
      pushToast(
        `Import finished: ${response.imported} imported, ${response.flagged.length} flagged.`,
        response.flagged.length > 0 ? "error" : "success",
      );
    } catch (error) {
      setImportError(parseApiError(error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <section aria-label="Import legacy listings" className={sectionClass}>
      <h2 className={headingClass}>Import legacy listings</h2>
      <p className={bodyClass}>
        Moving from a spreadsheet or an old system? Paste your listings as CSV
        (or pick the file). Rows are staged and checked first — clean rows
        import, problem rows are flagged with reasons so you can fix and re-run
        them. Rent prices are yearly, as everywhere in ShowNest.
      </p>
      <p className="mt-3 text-sm font-semibold text-navy dark:text-paper">
        Expected header row:
      </p>
      <code className="mt-1 block overflow-x-auto rounded-xl bg-paper px-3.5 py-2.5 font-mono text-xs text-navy dark:bg-abyss dark:text-paper">
        {SAMPLE_HEADER}
      </code>

      <form onSubmit={onImport} className="mt-4">
        <label
          htmlFor="import-csv"
          className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
        >
          CSV content
        </label>
        <textarea
          id="import-csv"
          rows={6}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={`${SAMPLE_HEADER}\nPalm Courtyard Villa,Jumeirah,Dubai,villa,rent,450000,5,4,6200,Private pool,active`}
          className="w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 font-mono text-xs text-navy placeholder:text-ink/40 focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper dark:placeholder:text-paper/40"
        />
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={importing}
            className={primaryButtonClass}
          >
            <IconSwap iconKey={importing ? "loading" : "idle"}>
              {importing ? (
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
                  <path d="M12 5v11m0 0 5-5m-5 5-5-5" />
                  <path d="M4 20h16" />
                </svg>
              )}
            </IconSwap>
            {importing ? "Importing…" : "Import listings"}
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className={secondaryButtonClass}
          >
            Choose .csv file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            aria-label="Choose a CSV file of legacy listings"
            onChange={onFileChosen}
          />
        </div>
      </form>

      {importError ? (
        <p
          role="alert"
          className="mt-3 text-sm font-medium text-red-700 dark:text-red-300"
        >
          {importError}
        </p>
      ) : null}

      {result ? (
        <div
          role="status"
          className="mt-4 rounded-xl border border-line bg-paper px-4 py-3 text-sm dark:border-deep dark:bg-abyss"
        >
          <p className="flex items-center gap-2.5 font-semibold tabular-nums text-navy dark:text-paper">
            {result.flagged.length === 0 ? <SuccessPulse /> : null}
            <span>
              {result.imported} imported · {result.flagged.length} flagged ·{" "}
              {result.staged} staged
            </span>
          </p>
          {result.flagged.length > 0 ? (
            <>
              <p className="mt-2 text-ink/70 dark:text-paper/70">
                Fix these rows and import again — imported rows are already live
                in your listings:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-ink/80 dark:text-paper/80">
                {result.flagged.map((flag) => (
                  <li key={flag.row}>
                    Row {flag.row}: {flag.reasons.join("; ")}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-ink/70 dark:text-paper/70">
              Every row passed checks. See them under Listings.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Latest audit entries; owner/admin only — a 403 hides the table. */
export function AuditLogSection() {
  const { data, isLoading, isError, error, refetch } = useGetAuditLogQuery({
    limit: 20,
    offset: 0,
  });
  const parsed = isError ? parseApiError(error) : null;

  return (
    <section aria-label="Audit log" className={`${sectionClass} max-w-3xl`}>
      <h2 className={headingClass}>Audit log</h2>
      <p className={bodyClass}>
        The latest 20 recorded actions in your agency — who did what, and when.
      </p>

      {isLoading ? (
        <div className="mt-4">
          <LoadingState label="Loading audit log…" />
        </div>
      ) : parsed?.status === 403 ? (
        <p
          className="mt-4 text-sm text-ink/70 dark:text-paper/70"
          role="status"
        >
          The audit log is available to agency owners and admins only.
        </p>
      ) : isError || !data ? (
        <div className="mt-4">
          <ErrorState
            message={parsed?.message ?? "Could not load the audit log."}
            onRetry={() => void refetch()}
          />
        </div>
      ) : data.items.length === 0 ? (
        <p className="mt-4 text-sm text-ink/70 dark:text-paper/70">
          Nothing recorded yet. Actions like imports and settings changes will
          appear here.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-ink/60 dark:border-deep dark:text-paper/60">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  When
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Action
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Entity
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Actor
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((entry) => (
                <tr
                  key={entry.id}
                  className="border-b border-line/60 transition-colors last:border-0 hover:bg-accent-soft/60 dark:border-deep/60 dark:hover:bg-abyss/60"
                >
                  <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">
                    {formatDateTime(entry.createdAt)}
                  </td>
                  <td className="py-2.5 pr-4 font-medium text-navy dark:text-paper">
                    {entry.action}
                  </td>
                  <td className="py-2.5 pr-4">
                    {entry.entity}
                    {entry.entityId ? (
                      <span className="block font-mono text-xs text-ink/50 dark:text-paper/50">
                        {entry.entityId.slice(0, 8)}…
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 font-mono text-xs">
                    {entry.actorUserId
                      ? `${entry.actorUserId.slice(0, 8)}…`
                      : "System"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.total > data.items.length ? (
            <p className="mt-3 text-sm text-ink/60 dark:text-paper/60">
              Showing the latest {data.items.length} of {data.total} entries.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
