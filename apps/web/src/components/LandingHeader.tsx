"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { primaryButtonClass } from "@/components/States";
import ThemeToggle from "@/components/ThemeToggle";

/**
 * Landing header: sticky, and compacts once the page scrolls —
 * padding and logo shrink smoothly so more of the page shows while
 * the account actions stay one tap away. Tap targets stay 44px.
 * The shrink transition uses the shared strong ease-out token and
 * is flattened by the global reduced-motion rule.
 */
export default function LandingHeader() {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      setCompact(window.scrollY > 24);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-navy/95 backdrop-blur">
      <div
        className={`mx-auto flex w-full max-w-6xl items-center justify-between px-5 transition-[padding] duration-300 ease-out-strong ${
          compact ? "py-2" : "py-4"
        }`}
      >
        <Link
          href="/"
          className={`inline-flex min-h-[44px] items-center font-bold text-paper transition-[font-size] duration-300 ease-out-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink ${
            compact ? "text-lg" : "text-xl"
          }`}
        >
          Show<span className="text-brass">Nest</span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link
            href="/login"
            className="hidden min-h-[44px] items-center whitespace-nowrap rounded-xl border border-paper/30 px-5 py-2.5 text-sm font-semibold text-paper transition duration-150 hover:border-brass active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink sm:inline-flex"
          >
            Log in
          </Link>
          <Link href="/signup" className={primaryButtonClass}>
            Create account
          </Link>
        </nav>
      </div>
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-brass/70 to-transparent"
      />
    </header>
  );
}
