"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import BuyerChat from "@/components/BuyerChat";
import {
  EXIT_TRANSITION,
  IconSwap,
  panelSpring,
} from "@/components/motion-primitives";
import { primaryButtonClass } from "@/components/States";
import { CHAT_SUBDOMAIN } from "@/lib/config";

const CODE_STORAGE_KEY = "shownest-widget-agency-code";
// Same shape as tenant subdomains: lowercase letters, digits, hyphens.
const CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;

/**
 * Floating chatbot on the landing page: bubble button bottom-right opens
 * a compact panel with the same BuyerChat used by /chat/[subdomain] —
 * no separate window or page. Tenant comes from NEXT_PUBLIC_CHAT_SUBDOMAIN
 * (build time); when unset, the visitor enters their agency code first.
 * No tenant is ever hardcoded or guessed.
 */
export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [subdomain, setSubdomain] = useState<string | null>(CHAT_SUBDOMAIN);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  // Remember a code the visitor entered earlier in this tab session.
  useEffect(() => {
    if (subdomain) return;
    try {
      const saved = window.sessionStorage.getItem(CODE_STORAGE_KEY);
      if (saved && CODE_PATTERN.test(saved)) setSubdomain(saved);
    } catch {
      // Storage unavailable: the code form still works for this open.
    }
  }, [subdomain]);

  useEffect(() => {
    if (open && !subdomain) codeInputRef.current?.focus();
  }, [open, subdomain]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function onSubmitCode(event: FormEvent) {
    event.preventDefault();
    const value = code.trim().toLowerCase();
    if (!CODE_PATTERN.test(value)) {
      setCodeError(
        "Agency codes are lowercase letters, numbers and hyphens — " +
          "check the code from your agency link.",
      );
      return;
    }
    setCodeError(null);
    setSubdomain(value);
    try {
      window.sessionStorage.setItem(CODE_STORAGE_KEY, value);
    } catch {
      // Non-fatal: chat still starts.
    }
  }

  return (
    <>
      <AnimatePresence>
        {open ? (
          <motion.div
            key="backdrop"
            aria-hidden="true"
            onClick={() => setOpen(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: EXIT_TRANSITION }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-navy/55 backdrop-blur-[2px] sm:bg-navy/25"
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {open ? (
          <motion.section
            key="panel"
            role="dialog"
            aria-label="Property chat"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.97,
              y: 12,
              transition: EXIT_TRANSITION,
            }}
            transition={panelSpring}
            style={{ transformOrigin: "100% 100%" }}
            className="fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col overflow-hidden rounded-t-3xl border border-line bg-paper shadow-panel dark:border-deep dark:bg-abyss sm:inset-x-auto sm:bottom-24 sm:right-5 sm:h-[min(600px,calc(100dvh-8rem))] sm:w-[380px] sm:rounded-3xl"
          >
            <header className="flex items-center justify-between gap-3 border-b-2 border-brass/70 bg-gradient-to-br from-navy to-harbor px-4 py-3">
              <div>
                <p className="font-bold text-paper">Property chat</p>
                <p className="text-xs text-paper/70">
                  Short answers. Matching listings, viewing booking.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-paper/25 bg-paper/10 px-3 py-1.5 text-sm font-semibold text-paper transition hover:bg-paper/20 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
              >
                Close
              </button>
            </header>

            {subdomain ? (
              <BuyerChat subdomain={subdomain} compact />
            ) : (
              <form
                onSubmit={onSubmitCode}
                className="flex flex-1 flex-col justify-center px-5 py-8"
              >
                <label
                  htmlFor="widget-agency-code"
                  className="text-base font-semibold text-navy dark:text-paper"
                >
                  Your agency code
                </label>
                <p className="mt-1 text-sm text-ink/70 dark:text-paper/70">
                  It is the last part of your agency chat link, for example{" "}
                  <span className="font-mono">marina-homes</span>. Then the chat
                  starts here — no new window.
                </p>
                <input
                  id="widget-agency-code"
                  ref={codeInputRef}
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="agency-code"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby={codeError ? "widget-code-error" : undefined}
                  className="mt-4 min-h-[44px] w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-base text-ink shadow-card placeholder:text-ink/40 transition focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-deep dark:text-paper dark:placeholder:text-paper/40"
                />
                {codeError ? (
                  <p
                    id="widget-code-error"
                    role="alert"
                    className="mt-2 text-sm font-medium text-red-700 dark:text-red-300"
                  >
                    {codeError}
                  </p>
                ) : null}
                <button type="submit" className={`${primaryButtonClass} mt-4`}>
                  Start chat
                </button>
              </form>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? "Close property chat" : "Open property chat"}
        className="fixed bottom-5 right-5 z-50 flex min-h-[56px] min-w-[56px] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-accent to-accent-deep px-6 py-3 font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink focus-visible:ring-offset-2 dark:focus-visible:ring-offset-abyss"
      >
        <IconSwap iconKey={open ? "close" : "chat"}>
          {open ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            </svg>
          )}
        </IconSwap>
        {open ? "Close" : "Chat"}
      </button>
    </>
  );
}
