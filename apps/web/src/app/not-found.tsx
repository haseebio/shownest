import Link from "next/link";
import {
  Eyebrow,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";

export default function NotFound() {
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-gradient-to-br from-navy via-harbor to-abyss px-5 py-16 text-paper">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-accent/25 blur-3xl"
      />
      <div className="relative w-full max-w-2xl animate-mask-reveal rounded-3xl border border-white/10 bg-paper p-6 text-ink shadow-panel dark:bg-deep dark:text-paper sm:p-10">
        <span
          aria-hidden="true"
          className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-brass/80 to-transparent"
        />
        <Eyebrow>404</Eyebrow>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-navy dark:text-paper">
          This page does not exist
        </h1>
        <p className="mt-3 text-ink/70 dark:text-paper/70">
          The link may be old, or the page may have moved. Head back to the
          homepage or open your dashboard.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/"
            className={`${primaryButtonClass} min-h-[52px] px-7 py-3.5`}
          >
            Go to homepage
          </Link>
          <Link href="/dashboard" className={secondaryButtonClass}>
            Open dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
