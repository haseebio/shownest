"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CountUp } from "@/components/motion-primitives";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import {
  capitalize,
  LEAD_STATUS_LABELS,
  sourceLabel,
  STATUS_LABELS,
  TYPE_LABELS,
  VIEWING_STATUS_LABELS,
} from "@/lib/format";
import { parseApiError } from "@/lib/http";
import type {
  LeadStatus,
  ListingStatus,
  ListingType,
  ViewingStatus,
} from "@/lib/types";
import {
  useGetAnalyticsOverviewQuery,
  useGetLeadsDailyQuery,
  useGetMarketStatsQuery,
} from "@/store/api";

/** Chart colours come from the app palette; greens/greys only for status. */
const STATUS_COLORS: Record<string, string> = {
  new: "#B98A2F",
  qualifying: "#2AA198",
  qualified: "#0B6B6F",
  booked: "#0E9F6E",
  lost: "#9CA3AF",
};
const FALLBACK_COLORS = ["#0B6B6F", "#B98A2F", "#0A1E38", "#C9A227", "#123152"];

const aed = new Intl.NumberFormat("en-AE", { maximumFractionDigits: 0 });

/** Recharts needs literal colours, so track the html.dark class live. */
function useDarkMode() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const update = () => setDark(root.classList.contains("dark"));
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

function chartTheme(dark: boolean) {
  return {
    tick: {
      fill: dark ? "rgba(255,249,243,0.7)" : "rgba(31,41,55,0.7)",
      fontSize: 12,
    },
    grid: dark ? "#17334F" : "#DCE7E7",
    tooltip: {
      backgroundColor: dark ? "#0D2438" : "#FFFFFF",
      border: `1px solid ${dark ? "#17334F" : "#DCE7E7"}`,
      borderRadius: 12,
      color: dark ? "#F6F9F9" : "#132433",
      fontSize: 13,
    },
  };
}

/** "2026-12-01" -> "1 Dec" without timezone shifting the day. */
function shortDate(isoDate: string) {
  const parts = isoDate.slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat("en-AE", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function KpiCard({
  label,
  value,
  note,
}: {
  label: string;
  value: React.ReactNode;
  note?: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60">
      <p className="text-sm font-semibold text-ink/60 dark:text-paper/60">
        {label}
      </p>
      <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-navy dark:text-paper">
        {value}
      </p>
      {note ? (
        <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">{note}</p>
      ) : null}
    </div>
  );
}

function ChartCard({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
    >
      <h2 className="text-lg font-bold text-navy dark:text-paper">{title}</h2>
      <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">{summary}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function BreakdownList({
  title,
  counts,
  labelFor,
}: {
  title: string;
  counts: Record<string, number>;
  labelFor: (key: string) => string;
}) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
    >
      <h2 className="text-lg font-bold text-navy dark:text-paper">{title}</h2>
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-ink/70 dark:text-paper/70">
          Nothing recorded yet — this fills in automatically as leads, viewings,
          and listings come in.
        </p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {entries.map(([key, count]) => (
            <li key={key} className="flex items-center justify-between gap-4">
              <span className="text-ink/80 dark:text-paper/80">
                {labelFor(key)}
              </span>
              <span className="font-bold tabular-nums text-navy dark:text-paper">
                {count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function AnalyticsPage() {
  const dark = useDarkMode();
  const theme = chartTheme(dark);
  const overview = useGetAnalyticsOverviewQuery();
  const daily = useGetLeadsDailyQuery(30);
  const market = useGetMarketStatsQuery();

  const dailyItems = useMemo(() => daily.data?.items ?? [], [daily.data]);
  const dailyTotal = dailyItems.reduce((sum, item) => sum + item.count, 0);
  const busiest = dailyItems.reduce<{ date: string; count: number } | null>(
    (best, item) => (best === null || item.count > best.count ? item : best),
    null,
  );

  const statusEntries = useMemo(
    () =>
      Object.entries(overview.data?.leadsByStatus ?? {}).map(
        ([status, count], index) => ({
          status,
          label: LEAD_STATUS_LABELS[status as LeadStatus] ?? capitalize(status),
          count,
          color:
            STATUS_COLORS[status] ??
            FALLBACK_COLORS[index % FALLBACK_COLORS.length],
        }),
      ),
    [overview.data],
  );
  const statusPie = statusEntries.filter((entry) => entry.count > 0);

  const sourceEntries = useMemo(
    () =>
      Object.entries(overview.data?.leadsBySource ?? {})
        .map(([source, count]) => ({
          source,
          label: sourceLabel(source),
          count,
        }))
        .sort((a, b) => b.count - a.count),
    [overview.data],
  );

  if (overview.isLoading || daily.isLoading || market.isLoading) {
    return (
      <div>
        <Eyebrow>Analytics</Eyebrow>
        <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
          Analytics
        </h1>
        <div className="mt-8">
          <LoadingState label="Loading analytics…" />
        </div>
      </div>
    );
  }

  const firstError = overview.error ?? daily.error ?? market.error;
  if (firstError || !overview.data) {
    return (
      <div>
        <Eyebrow>Analytics</Eyebrow>
        <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
          Analytics
        </h1>
        <div className="mt-8">
          <ErrorState
            message={parseApiError(firstError).message}
            onRetry={() => {
              void overview.refetch();
              void daily.refetch();
              void market.refetch();
            }}
          />
        </div>
      </div>
    );
  }

  const data = overview.data;
  const noLeadsYet = data.leadsTotal === 0;

  return (
    <div>
      <Eyebrow>Analytics</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Analytics
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-ink/70 dark:text-paper/70">
        Your pipeline in numbers, straight from your own leads, viewings, and
        listings. Nothing here is estimated — every figure is counted by the
        server.
      </p>

      {noLeadsYet ? (
        <div className="mt-6">
          <EmptyState
            title="No leads yet"
            message="Share your chat link or connect WhatsApp and leads will start showing up here. The charts below stay at zero until then — no placeholder numbers."
          >
            <Link href="/dashboard/settings" className={primaryButtonClass}>
              Get your chat link
            </Link>
          </EmptyState>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total leads"
          value={<CountUp value={data.leadsTotal} />}
        />
        <KpiCard
          label="Conversion rate"
          value={
            <CountUp
              value={data.conversionRate * 100}
              format={(n) => `${n.toFixed(1)}%`}
            />
          }
          note="Share of leads that converted"
        />
        <KpiCard
          label="Average lead score"
          value={
            data.avgLeadScore === null ? (
              "—"
            ) : (
              <CountUp value={data.avgLeadScore} format={(n) => n.toFixed(1)} />
            )
          }
          note={data.avgLeadScore === null ? "No lead scored yet" : undefined}
        />
        <KpiCard
          label="Total viewings"
          value={<CountUp value={data.viewingsTotal} />}
        />
      </div>

      <div className="mt-6">
        <ChartCard
          title="Leads per day — last 30 days"
          summary={
            dailyItems.length === 0
              ? "No daily lead data yet."
              : `${dailyTotal} lead${dailyTotal === 1 ? "" : "s"} in the last 30 days${
                  busiest && busiest.count > 0
                    ? `; busiest day ${shortDate(busiest.date)} with ${busiest.count}.`
                    : "."
                }`
          }
        >
          <figure
            role="img"
            aria-label={`Area chart of leads per day for the last 30 days. ${dailyTotal} leads total.`}
          >
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart
                data={dailyItems}
                margin={{ top: 8, right: 12, bottom: 0, left: -16 }}
              >
                <defs>
                  <linearGradient id="leadsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0B6B6F" stopOpacity={0.45} />
                    <stop
                      offset="100%"
                      stopColor="#B98A2F"
                      stopOpacity={0.08}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke={theme.grid}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  tick={theme.tick}
                  axisLine={{ stroke: theme.grid }}
                  tickLine={false}
                  minTickGap={32}
                />
                <YAxis
                  allowDecimals={false}
                  tick={theme.tick}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={theme.tooltip}
                  labelFormatter={(label) => shortDate(String(label))}
                  formatter={(value) => [value, "Leads"]}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  name="Leads"
                  stroke="#0B6B6F"
                  strokeWidth={2.5}
                  fill="url(#leadsFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </figure>
          {dailyItems.length > 0 ? (
            <table className="sr-only">
              <caption>Leads per day, last 30 days</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Leads</th>
                </tr>
              </thead>
              <tbody>
                {dailyItems.map((item) => (
                  <tr key={item.date}>
                    <td>{shortDate(item.date)}</td>
                    <td>{item.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </ChartCard>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <ChartCard
          title="Leads by status"
          summary={
            statusPie.length === 0
              ? "No leads to break down yet."
              : statusEntries
                  .filter((entry) => entry.count > 0)
                  .map((entry) => `${entry.label}: ${entry.count}`)
                  .join(" · ")
          }
        >
          {statusPie.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink/60 dark:text-paper/60">
              The breakdown appears once your first lead arrives.
            </p>
          ) : (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <figure
                role="img"
                aria-label={`Donut chart of leads by status. ${statusEntries
                  .map((entry) => `${entry.label} ${entry.count}`)
                  .join(", ")}.`}
                className="w-full max-w-[260px] shrink-0"
              >
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Tooltip
                      contentStyle={theme.tooltip}
                      formatter={(value, name) => [value, name]}
                    />
                    <Pie
                      data={statusPie}
                      dataKey="count"
                      nameKey="label"
                      innerRadius={62}
                      outerRadius={96}
                      paddingAngle={2}
                      stroke={dark ? "#06121F" : "#F6F9F9"}
                      strokeWidth={2}
                    >
                      {statusPie.map((entry) => (
                        <Cell key={entry.status} fill={entry.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </figure>
              <ul className="w-full space-y-2 text-sm">
                {statusEntries.map((entry) => (
                  <li key={entry.status} className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-block h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: entry.color }}
                    />
                    <span className="flex-1 text-ink/80 dark:text-paper/80">
                      {entry.label}
                    </span>
                    <span className="font-bold tabular-nums text-navy dark:text-paper">
                      {entry.count}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Leads by source"
          summary={
            sourceEntries.length === 0
              ? "No lead sources recorded yet."
              : sourceEntries
                  .map((entry) => `${entry.label}: ${entry.count}`)
                  .join(" · ")
          }
        >
          {sourceEntries.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink/60 dark:text-paper/60">
              Sources appear once leads start coming in.
            </p>
          ) : (
            <figure
              role="img"
              aria-label={`Bar chart of leads by source. ${sourceEntries
                .map((entry) => `${entry.label} ${entry.count}`)
                .join(", ")}.`}
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  data={sourceEntries}
                  margin={{ top: 8, right: 12, bottom: 0, left: -16 }}
                >
                  <CartesianGrid
                    stroke={theme.grid}
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={theme.tick}
                    axisLine={{ stroke: theme.grid }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={theme.tick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={theme.tooltip}
                    cursor={{
                      fill: dark
                        ? "rgba(255,201,60,0.08)"
                        : "rgba(255,107,74,0.08)",
                    }}
                    formatter={(value) => [value, "Leads"]}
                  />
                  <Bar dataKey="count" name="Leads" radius={[8, 8, 0, 0]}>
                    {sourceEntries.map((entry, index) => (
                      <Cell
                        key={entry.source}
                        fill={
                          index === 0
                            ? "#0B6B6F"
                            : index === 1
                              ? "#B98A2F"
                              : "#C9A227"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </figure>
          )}
        </ChartCard>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <BreakdownList
          title="Viewings by status"
          counts={data.viewingsByStatus}
          labelFor={(key) =>
            VIEWING_STATUS_LABELS[key as ViewingStatus] ?? capitalize(key)
          }
        />
        <BreakdownList
          title="Listings by status"
          counts={data.listingsByStatus}
          labelFor={(key) =>
            STATUS_LABELS[key as ListingStatus] ?? capitalize(key)
          }
        />
        <BreakdownList
          title="Follow-ups by status"
          counts={data.followUpsByStatus}
          labelFor={(key) => capitalize(key.replace(/_/g, " "))}
        />
      </div>

      <section
        aria-label="Market medians from your listings"
        className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Market medians from your listings
        </h2>
        <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
          Median asking price per area, type, and purpose — computed from your
          own listings only, so small groups move fast.
        </p>
        {!market.data || market.data.items.length === 0 ? (
          <div className="mt-4">
            <p className="text-sm text-ink/60 dark:text-paper/60">
              No listings yet, so there are no medians to show. Add listings and
              this table fills in.
            </p>
            <Link
              href="/dashboard/listings/new"
              className={`${secondaryButtonClass} mt-3`}
            >
              Add a listing
            </Link>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-ink/60 dark:border-deep dark:text-paper/60">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Area
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Purpose
                  </th>
                  <th
                    scope="col"
                    className="py-2 pr-4 text-right font-semibold"
                  >
                    Median price
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Listings
                  </th>
                </tr>
              </thead>
              <tbody>
                {market.data.items.map((item, index) => (
                  <tr
                    key={`${item.area}-${item.type}-${item.purpose}-${index}`}
                    className="border-b border-line/60 transition-colors last:border-0 hover:bg-accent-soft/60 dark:border-deep/60 dark:hover:bg-abyss/60"
                  >
                    <td className="py-2.5 pr-4 font-medium text-navy dark:text-paper">
                      {item.area}
                    </td>
                    <td className="py-2.5 pr-4">
                      {TYPE_LABELS[item.type as ListingType] ??
                        capitalize(item.type)}
                    </td>
                    <td className="py-2.5 pr-4">{capitalize(item.purpose)}</td>
                    <td className="py-2.5 pr-4 text-right font-semibold tabular-nums">
                      AED {aed.format(item.medianPriceAed)}
                      {item.purpose === "rent" ? " / year" : ""}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      {item.listingCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
