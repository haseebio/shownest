import type { ReactNode } from "react";

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-accent-ink">
      {children}
    </p>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="space-y-3"
    >
      <div className="skeleton h-6 w-48 rounded-lg" />
      <div className="skeleton h-32 rounded-2xl" />
      <div className="skeleton h-32 rounded-2xl" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-red-200 bg-red-50 px-5 py-6 dark:border-red-900/50 dark:bg-red-950/30"
    >
      <p className="font-semibold text-red-900 dark:text-red-200">
        Something went wrong
      </p>
      <p className="mt-1 text-sm text-red-800 dark:text-red-300">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white transition duration-150 hover:bg-red-800 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white/60 px-5 py-10 text-center shadow-card dark:border-deep dark:bg-deep/40">
      <p className="text-lg font-semibold text-navy dark:text-paper">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-ink/70 dark:text-paper/70">
        {message}
      </p>
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}

export const primaryButtonClass =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accent to-accent-deep px-5 py-2.5 text-sm font-bold text-white shadow-glow transition duration-150 hover:brightness-110 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-abyss";

export const secondaryButtonClass =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm font-semibold text-ink shadow-card transition duration-150 hover:border-accent-ink active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:cursor-not-allowed disabled:opacity-60 dark:border-deep dark:bg-deep dark:text-paper";
