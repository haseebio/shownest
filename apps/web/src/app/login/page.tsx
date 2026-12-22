import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import LoginForm from "@/components/LoginForm";
import ThemeToggle from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Log in",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen w-full flex-col overflow-hidden bg-gradient-to-br from-navy via-harbor to-abyss px-5 py-6 text-paper">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-accent/25 blur-3xl"
      />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center text-xl font-bold text-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
        >
          Show<span className="text-brass">Nest</span>
        </Link>
        <ThemeToggle />
      </div>
      <div className="relative z-10 flex flex-1 items-center justify-center py-12">
        <div className="relative w-full max-w-md animate-mask-reveal rounded-3xl border border-white/10 bg-paper p-6 text-ink shadow-panel dark:bg-deep dark:text-paper sm:p-8">
          <span
            aria-hidden="true"
            className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-brass/80 to-transparent"
          />
          <Suspense
            fallback={
              <p role="status" className="text-ink/70 dark:text-paper/70">
                Loading…
              </p>
            }
          >
            <LoginForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
