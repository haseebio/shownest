"use client";

import Link from "next/link";
import { use, useEffect, useState, type FormEvent } from "react";
import {
  LeadStatusBadge,
  NeedsHumanBadge,
  NoShowRiskBadge,
  ScoreBadge,
  ViewingStatusBadge,
} from "@/components/Badges";
import {
  EmptyState,
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { IconSwap } from "@/components/motion-primitives";
import {
  LEAD_STATUS_LABELS,
  capitalize,
  formatBudgetRange,
  formatDateTime,
  formatDubaiDateTime,
  sourceLabel,
} from "@/lib/format";
import { parseApiError } from "@/lib/http";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/types";
import {
  useGetLeadQuery,
  useListViewingsQuery,
  useUpdateLeadStatusMutation,
} from "@/store/api";
import { useUiStore } from "@/store/ui";

function roleLabel(role: string) {
  switch (role) {
    case "buyer":
    case "user":
      return "Buyer";
    case "ai":
    case "assistant":
      return "Assistant";
    case "agent":
    case "human":
      return "Agent";
    default:
      return capitalize(role);
  }
}

function isBuyerRole(role: string) {
  return role === "buyer" || role === "user";
}

export default function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const pushToast = useUiStore((state) => state.pushToast);
  const { data, isLoading, isError, error, refetch } = useGetLeadQuery(id);
  const [updateStatus, { isLoading: saving }] = useUpdateLeadStatusMutation();
  const viewingsQuery = useListViewingsQuery({ limit: 100, offset: 0 });
  const leadViewings = (viewingsQuery.data?.items ?? [])
    .filter((viewing) => viewing.leadId === id)
    .sort(
      (a, b) =>
        new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime(),
    );
  const [draftStatus, setDraftStatus] = useState<LeadStatus | "">("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const lead = data?.lead;
  useEffect(() => {
    if (lead) setDraftStatus(lead.status);
  }, [lead]);

  async function onSaveStatus(event: FormEvent) {
    event.preventDefault();
    if (!lead || !draftStatus || draftStatus === lead.status) return;
    setSaveError(null);
    try {
      await updateStatus({ id, status: draftStatus }).unwrap();
      pushToast(`Lead marked ${LEAD_STATUS_LABELS[draftStatus]}.`);
    } catch (err) {
      setSaveError(parseApiError(err).message);
    }
  }

  if (isLoading) {
    return (
      <div>
        <Eyebrow>Leads</Eyebrow>
        <div className="mt-6">
          <LoadingState label="Loading lead…" />
        </div>
      </div>
    );
  }

  if (isError || !data || !lead) {
    const parsed = parseApiError(error);
    return (
      <div>
        <Eyebrow>Leads</Eyebrow>
        <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
          Lead
        </h1>
        <div className="mt-8">
          {parsed.status === 404 ? (
            <EmptyState
              title="Lead not found"
              message="This lead does not exist in your agency, or it was removed."
            >
              <Link href="/dashboard/leads" className={primaryButtonClass}>
                Back to leads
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

  const qualification = data.qualification;
  const contactFacts: Array<[string, string]> = [
    ["Name", lead.name ?? "Not given yet"],
    ["Phone", lead.phone ?? "Not given yet"],
    ["Email", lead.email ?? "Not given yet"],
    ["Source", sourceLabel(lead.source)],
    ["Created", formatDateTime(lead.createdAt)],
  ];
  const qualificationFacts: Array<[string, string]> = qualification
    ? [
        [
          "Intent",
          qualification.intent ? capitalize(qualification.intent) : "Not set",
        ],
        [
          "Budget",
          formatBudgetRange(
            qualification.budgetMinAed,
            qualification.budgetMaxAed,
          ),
        ],
        ["Timeline", qualification.timeline ?? "Not set"],
        ["Area", qualification.area ?? "Not set"],
        [
          "Beds needed",
          qualification.bedsNeeded != null
            ? String(qualification.bedsNeeded)
            : "Not set",
        ],
        [
          "Qualification",
          lead.qualificationStatus
            ? capitalize(lead.qualificationStatus)
            : qualification.complete
              ? "Complete"
              : "In progress",
        ],
      ]
    : [];

  return (
    <div className="max-w-4xl">
      <Eyebrow>Leads</Eyebrow>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold text-navy dark:text-paper">
          {lead.name ?? "Unknown name"}
        </h1>
        <LeadStatusBadge status={lead.status} />
        <ScoreBadge score={lead.score} />
        {lead.needsHuman ? <NeedsHumanBadge /> : null}
      </div>
      <p className="mt-2 text-ink/70 dark:text-paper/70">
        {[lead.phone, lead.email].filter(Boolean).join(" · ") ||
          "No contact details yet"}
      </p>

      <div className="mt-7 grid gap-4 lg:grid-cols-2">
        <section
          aria-label="Contact details"
          className="rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
        >
          <h2 className="text-lg font-bold text-navy dark:text-paper">
            Contact
          </h2>
          <dl className="mt-4 space-y-3 text-sm">
            {contactFacts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="font-semibold text-ink/60 dark:text-paper/60">
                  {label}
                </dt>
                <dd className="break-all text-right font-medium tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section
          aria-label="Qualification summary"
          className="rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
        >
          <h2 className="text-lg font-bold text-navy dark:text-paper">
            Qualification
          </h2>
          {qualification ? (
            <dl className="mt-4 space-y-3 text-sm">
              {qualificationFacts.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="font-semibold text-ink/60 dark:text-paper/60">
                    {label}
                  </dt>
                  <dd className="text-right font-medium tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-4">
                <dt className="font-semibold text-ink/60 dark:text-paper/60">
                  Score
                </dt>
                <dd>
                  <ScoreBadge score={lead.score} />
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-sm text-ink/70 dark:text-paper/70">
              No qualification answers yet. They appear here as the buyer chats.
            </p>
          )}
        </section>
      </div>

      <section
        aria-label="Update lead status"
        className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Lead status
        </h2>
        <form
          onSubmit={onSaveStatus}
          className="mt-4 flex flex-wrap items-end gap-3"
        >
          <div>
            <label
              htmlFor="lead-status"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Status
            </label>
            <select
              id="lead-status"
              value={draftStatus}
              onChange={(e) => setDraftStatus(e.target.value as LeadStatus)}
              className="min-h-[44px] rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper"
            >
              {LEAD_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {LEAD_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={saving || !draftStatus || draftStatus === lead.status}
            aria-describedby={
              !saving && draftStatus === lead.status
                ? "lead-status-hint"
                : undefined
            }
            className={primaryButtonClass}
          >
            <IconSwap iconKey={saving ? "loading" : "idle"}>
              {saving ? (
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
            {saving ? "Saving…" : "Save status"}
          </button>
        </form>
        {!saving && draftStatus === lead.status ? (
          <p
            id="lead-status-hint"
            className="mt-2 text-sm text-ink/60 dark:text-paper/60"
          >
            Pick a different status and Save unlocks.
          </p>
        ) : null}
        {saveError ? (
          <p
            role="alert"
            className="mt-3 text-sm font-medium text-red-700 dark:text-red-300"
          >
            {saveError}
          </p>
        ) : null}
      </section>

      <section
        aria-label="Viewings for this lead"
        className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-navy dark:text-paper">
            Viewings
          </h2>
          <Link
            href={`/dashboard/viewings?leadId=${id}`}
            className={secondaryButtonClass}
          >
            Book a viewing
          </Link>
        </div>
        {viewingsQuery.isLoading ? (
          <div className="mt-4">
            <LoadingState label="Loading viewings…" />
          </div>
        ) : viewingsQuery.isError ? (
          <div className="mt-4">
            <ErrorState
              message={parseApiError(viewingsQuery.error).message}
              onRetry={() => void viewingsQuery.refetch()}
            />
          </div>
        ) : leadViewings.length === 0 ? (
          <p className="mt-4 text-sm text-ink/70 dark:text-paper/70">
            No viewings booked for this lead yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line dark:divide-deep">
            {leadViewings.map((viewing) => (
              <li
                key={viewing.id}
                className="-mx-2 flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-3 text-sm transition-colors hover:bg-accent-soft/60 dark:hover:bg-abyss/60"
              >
                <div>
                  <p className="font-semibold text-navy dark:text-paper">
                    {viewing.listingTitle ?? "Listing"}
                  </p>
                  <p className="text-ink/60 dark:text-paper/60">
                    {formatDubaiDateTime(viewing.scheduledAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ViewingStatusBadge status={viewing.status} />
                  <NoShowRiskBadge risk={viewing.noShowRisk} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Conversation transcript"
        className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Conversation
        </h2>
        {data.messages.length === 0 ? (
          <p className="mt-4 text-sm text-ink/70 dark:text-paper/70">
            No messages yet.
          </p>
        ) : (
          <ol className="mt-5 flex flex-col gap-3">
            {data.messages.map((message, index) => {
              const buyer = isBuyerRole(message.role);
              return (
                <li
                  key={`${message.createdAt}-${index}`}
                  className={`flex ${buyer ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 sm:max-w-[75%] ${
                      buyer
                        ? "rounded-br-md bg-gradient-to-r from-accent to-accent-deep font-medium text-white"
                        : "rounded-bl-md border border-line bg-paper text-ink dark:border-deep dark:bg-abyss dark:text-paper"
                    }`}
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide opacity-70">
                      {roleLabel(message.role)}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap">{message.text}</p>
                    <p className="mt-1 text-xs tabular-nums opacity-60">
                      {formatDateTime(message.createdAt)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="mt-7">
        <Link href="/dashboard/leads" className={secondaryButtonClass}>
          Back to leads
        </Link>
      </div>
    </div>
  );
}
