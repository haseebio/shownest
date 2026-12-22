"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { Provider } from "react-redux";
import { setupListeners } from "@reduxjs/toolkit/query";
import { getRefreshToken } from "@/lib/auth-storage";
import { fetchMe } from "@/lib/http";
import { refreshSession } from "@/store/api";
import { clearAuth, setSession, setStatus } from "@/store/auth-slice";
import { makeStore, useAppDispatch, useAppStore, type AppStore } from "@/store";
import { useUiStore } from "@/store/ui";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { EXIT_TRANSITION, SuccessPulse } from "@/components/motion-primitives";

/**
 * On load, if a refresh token exists, silently restore the session
 * (refresh + /auth/me) before guarded pages render — no flash of /login.
 * Uses the same shared-promise refresh as the API layer so a restore can
 * never race a query-triggered refresh and trip reuse detection.
 */
function SessionRestore() {
  const dispatch = useAppDispatch();
  const store = useAppStore();

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      // The Google callback page sets status itself; don't fight it.
      if (store.getState().auth.status !== "unknown") return;
      if (!getRefreshToken()) {
        dispatch(setStatus("unauthenticated"));
        return;
      }
      dispatch(setStatus("restoring"));
      const refreshed = await refreshSession(dispatch);
      if (cancelled) return;
      if (!refreshed) {
        dispatch(clearAuth());
        return;
      }
      const accessToken = store.getState().auth.accessToken;
      const user = accessToken ? await fetchMe(accessToken) : null;
      if (cancelled) return;
      if (user && accessToken) {
        dispatch(setSession({ user, accessToken }));
      } else {
        dispatch(clearAuth());
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, [dispatch, store]);

  return null;
}

/**
 * RTK Query refetch-on-focus: the polling fallback when the realtime
 * socket is offline — returning to the tab refreshes leads/viewings.
 */
function FocusRefetch() {
  const store = useAppStore();
  useEffect(() => setupListeners(store.dispatch), [store]);
  return null;
}

function Toasts() {
  const toasts = useUiStore((state) => state.toasts);
  const dismissToast = useUiStore((state) => state.dismissToast);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: 8,
              scale: 0.97,
              transition: EXIT_TRANSITION,
            }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            role={toast.kind === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-panel ${
              toast.kind === "error"
                ? "bg-red-700 text-white"
                : "bg-navy text-paper dark:bg-paper dark:text-navy"
            }`}
          >
            {/* Tip 1: success is a drawn check + pulse, not just words. */}
            {toast.kind === "success" ? <SuccessPulse /> : null}
            <p className="min-w-0 flex-1 pt-0.5">
              {toast.message}
              {toast.href ? (
                <>
                  {" "}
                  <Link
                    href={toast.href}
                    onClick={() => dismissToast(toast.id)}
                    className="font-semibold underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
                  >
                    {toast.hrefLabel ?? "Open"}
                  </Link>
                </>
              ) : null}
            </p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base font-bold leading-none transition duration-150 hover:bg-white/15 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
            >
              ×
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export default function Providers({ children }: { children: ReactNode }) {
  const storeRef = useRef<AppStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = makeStore();
  }
  return (
    <Provider store={storeRef.current}>
      {/* Reduced motion: transform/layout animation off, opacity kept. */}
      <MotionConfig reducedMotion="user">
        <SessionRestore />
        <FocusRefetch />
        {children}
        <Toasts />
      </MotionConfig>
    </Provider>
  );
}
