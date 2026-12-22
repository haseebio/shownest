"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { EXIT_TRANSITION, panelSpring } from "@/components/motion-primitives";
import DashboardChat from "@/components/DashboardChat";
import ThemeToggle from "@/components/ThemeToggle";
import { useRealtime } from "@/lib/realtime";
import { useAppDispatch, useAppSelector } from "@/store";
import { logout } from "@/store/auth-actions";
import { useUiStore } from "@/store/ui";

// Analytics/Settings are secondary: grouped below a divider and demoted
// visually (tip 9) — every route stays in the nav.
const NAV: ReadonlyArray<{
  href: string;
  label: string;
  secondary?: boolean;
}> = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard/listings", label: "Listings" },
  { href: "/dashboard/leads", label: "Leads" },
  { href: "/dashboard/viewings", label: "Viewings" },
  { href: "/dashboard/analytics", label: "Analytics", secondary: true },
  { href: "/dashboard/settings", label: "Settings", secondary: true },
];

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function RealtimeDot({ status }: { status: string }) {
  if (status === "live") {
    return (
      <span
        aria-hidden="true"
        className="relative inline-flex h-2 w-2 shrink-0"
      >
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${
        status === "connecting"
          ? "animate-pulse bg-amber-400 motion-reduce:animate-none"
          : "bg-ink/30 dark:bg-paper/30"
      }`}
    />
  );
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { user, status } = useAppSelector((state) => state.auth);
  const mobileMenuOpen = useUiStore((state) => state.mobileMenuOpen);
  const setMobileMenuOpen = useUiStore((state) => state.setMobileMenuOpen);
  const pushToast = useUiStore((state) => state.pushToast);
  const realtimeStatus = useUiStore((state) => state.realtimeStatus);

  // Live lead/viewing updates; disconnects on logout (token clears).
  useRealtime();

  // Client guard is UX, not security — the api enforces auth, roles, and
  // tenant scoping on every request.
  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, setMobileMenuOpen]);

  async function onLogout() {
    await logout(dispatch);
    pushToast("Logged out.");
    router.replace("/login");
  }

  if (status === "unknown" || status === "restoring") {
    return (
      <main className="flex min-h-screen items-center justify-center px-5">
        <div className="w-full max-w-sm space-y-3">
          <div aria-hidden="true" className="skeleton h-6 w-48 rounded-lg" />
          <div aria-hidden="true" className="skeleton h-32 rounded-2xl" />
          <p role="status" className="text-ink/70 dark:text-paper/70">
            Loading your dashboard…
          </p>
        </div>
      </main>
    );
  }

  if (status !== "authenticated" || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center px-5">
        <p role="status" className="text-ink/70 dark:text-paper/70">
          Redirecting to log in…
        </p>
      </main>
    );
  }

  // Tip 2: the active pill is one shared element that slides between
  // items (layoutId). Tip 7: the spring is stiff enough that switching
  // still feels instant. Desktop/mobile get separate ids — both navs
  // are mounted at once, so one id would fight itself.
  const renderNav = (pillId: string) => (
    <ul className="space-y-1">
      {NAV.map((item, index) => {
        const active = isActive(pathname, item.href);
        const firstSecondary = item.secondary && !NAV[index - 1]?.secondary;
        return (
          <li key={item.href}>
            {firstSecondary ? (
              <span
                aria-hidden="true"
                className="mx-3.5 mb-2 mt-3 block h-px bg-line dark:bg-deep"
              />
            ) : null}
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[44px] items-center gap-1 rounded-xl px-3.5 py-2.5 transition-colors duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink active:scale-[0.98] ${
                active
                  ? `${item.secondary ? "text-[13px]" : "text-sm"} font-bold text-white`
                  : item.secondary
                    ? "text-[13px] font-medium text-ink/55 hover:bg-line/70 hover:text-ink/80 dark:text-paper/55 dark:hover:bg-deep dark:hover:text-paper/80"
                    : "text-sm font-semibold text-ink/80 hover:bg-line/70 dark:text-paper/80 dark:hover:bg-deep"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId={pillId}
                  aria-hidden="true"
                  transition={{ type: "spring", stiffness: 700, damping: 45 }}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-accent to-accent-deep shadow-glow"
                />
              ) : null}
              <span
                aria-hidden="true"
                className="relative z-10 w-4 shrink-0 text-center"
              >
                {active ? "✓" : ""}
              </span>
              <span className="relative z-10">{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-gradient-to-b from-white/80 to-paper/60 px-4 py-5 dark:border-deep dark:from-deep/50 dark:to-abyss/40 lg:flex">
        <Link
          href="/dashboard"
          className="inline-flex min-h-[44px] items-center px-2 text-xl font-bold text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          Show<span className="text-accent-ink">Nest</span>
        </Link>
        <span
          aria-hidden="true"
          className="mx-2 mt-3 block h-px bg-gradient-to-r from-brass/70 via-brass/25 to-transparent"
        />
        <nav aria-label="Dashboard" className="mt-6 flex-1">
          {renderNav("nav-pill-desktop")}
        </nav>
        <p className="flex items-center gap-2 px-2 text-xs font-medium text-ink/60 dark:text-paper/60">
          <RealtimeDot status={realtimeStatus} />
          <span role="status">
            {realtimeStatus === "live"
              ? "Live updates on"
              : realtimeStatus === "connecting"
                ? "Connecting…"
                : "Live updates off"}
          </span>
        </p>
        <p className="mt-2 px-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink/50 dark:text-paper/50">
          Phase 4 · Analytics + scale
        </p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <AnimatePresence>
          {mobileMenuOpen ? (
            <motion.div
              key="mobile-nav-backdrop"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: EXIT_TRANSITION }}
              transition={{ duration: 0.18 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-30 bg-abyss/50 backdrop-blur-[2px] lg:hidden"
            />
          ) : null}
        </AnimatePresence>
        {/* Top bar */}
        <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur dark:border-deep dark:bg-abyss/90">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-line bg-white px-4 py-1.5 text-sm font-semibold text-ink shadow-card transition duration-150 hover:border-accent-ink active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-deep dark:bg-deep dark:text-paper lg:hidden"
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              >
                Menu
              </button>
              <Link
                href="/dashboard"
                className="inline-flex min-h-[44px] items-center text-lg font-bold text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper lg:hidden"
              >
                Show<span className="text-accent-ink">Nest</span>
              </Link>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <span
                role="status"
                aria-label={
                  realtimeStatus === "live"
                    ? "Live updates on"
                    : "Live updates off"
                }
                title={
                  realtimeStatus === "live"
                    ? "Live updates on"
                    : "Live updates off"
                }
                className="inline-flex lg:hidden"
              >
                <RealtimeDot status={realtimeStatus} />
              </span>
              <span className="hidden max-w-[12rem] truncate text-sm font-medium text-ink/80 dark:text-paper/80 sm:block">
                {user.name}
              </span>
              <ThemeToggle />
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-white px-4 py-1.5 text-sm font-semibold text-ink shadow-card transition duration-150 hover:border-accent-ink active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-deep dark:bg-deep dark:text-paper"
              >
                Log out
              </button>
            </div>
          </div>
          <AnimatePresence initial={false}>
            {mobileMenuOpen ? (
              <motion.nav
                key="mobile-nav"
                id="mobile-nav"
                aria-label="Dashboard"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{
                  height: 0,
                  opacity: 0,
                  transition: EXIT_TRANSITION,
                }}
                transition={panelSpring}
                className="overflow-hidden border-t border-line dark:border-deep lg:hidden"
              >
                <div className="px-4 py-3">{renderNav("nav-pill-mobile")}</div>
              </motion.nav>
            ) : null}
          </AnimatePresence>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>
      </div>
      <DashboardChat />
    </div>
  );
}
