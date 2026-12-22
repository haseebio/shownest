// Weekly PDF report run (Phase 4).
//
// Every Monday 06:00 Asia/Dubai the worker asks the api for the tenant
// list, downloads each tenant's weekly PDF from the ai-service, and stores
// it under REPORTS_DIR. The dashboard download button serves the same PDF
// on demand; this run is the scheduled archive. Failures are per-tenant:
// one bad tenant never blocks the rest, and nothing is faked — a failed
// download is logged and counted, never written as an empty file.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export function dubaiParts(date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    weekday: parts.weekday, // Mon, Tue, ...
    hour: Number(parts.hour),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function isWeeklyReportTime(date, lastRunDateKey) {
  const { weekday, hour, dateKey } = dubaiParts(date);
  return weekday === "Mon" && hour >= 6 && lastRunDateKey !== dateKey;
}

export function createWeeklyReporter({
  config,
  fetchImpl = fetch,
  logger = console,
}) {
  const reportsDir = config.reportsDir ?? "./reports-data";
  let lastRunDateKey = null;
  let running = false;

  async function runOnce(now = new Date()) {
    if (running) return { skipped: true };
    running = true;
    const { dateKey } = dubaiParts(now);
    let saved = 0;
    let failed = 0;
    try {
      const tenantsRes = await fetchImpl(`${config.apiUrl}/internal/tenants`, {
        headers: { "x-internal-key": config.internalApiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!tenantsRes.ok) {
        throw new Error(`tenant list failed: HTTP ${tenantsRes.status}`);
      }
      const { items = [] } = await tenantsRes.json();
      await mkdir(reportsDir, { recursive: true });
      for (const tenant of items) {
        try {
          const pdfRes = await fetchImpl(
            `${config.aiServiceUrl}/reports/weekly.pdf?tenantId=${encodeURIComponent(tenant.id)}`,
            {
              headers: { "x-internal-key": config.internalApiKey },
              signal: AbortSignal.timeout(30_000),
            },
          );
          if (!pdfRes.ok) throw new Error(`HTTP ${pdfRes.status}`);
          const bytes = Buffer.from(await pdfRes.arrayBuffer());
          if (!bytes.subarray(0, 4).equals(Buffer.from("%PDF"))) {
            throw new Error("response was not a PDF");
          }
          const name = `${tenant.subdomain ?? tenant.id}-${dateKey}.pdf`;
          await writeFile(path.join(reportsDir, name), bytes);
          saved++;
        } catch (error) {
          failed++;
          logger.error(
            `weekly report failed for tenant ${tenant.id}: ${error.message}`,
          );
        }
      }
      lastRunDateKey = dateKey;
      logger.log(
        `weekly reports ${dateKey}: ${saved} saved, ${failed} failed, ${items.length} tenants`,
      );
      return { saved, failed, tenants: items.length, dateKey };
    } finally {
      running = false;
    }
  }

  async function maybeRun(now = new Date()) {
    if (!isWeeklyReportTime(now, lastRunDateKey)) return { skipped: true };
    return runOnce(now);
  }

  return {
    runOnce,
    maybeRun,
    get lastRunDateKey() {
      return lastRunDateKey;
    },
  };
}
