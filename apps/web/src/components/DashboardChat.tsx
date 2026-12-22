"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import BuyerChat from "@/components/BuyerChat";
import {
  EASE_OUT,
  EXIT_TRANSITION,
  IconSwap,
  enterSpring,
  panelSpring,
} from "@/components/motion-primitives";
import { askAssistant } from "@/lib/assistant";
import { useAppSelector, useAppStore } from "@/store";
import { useGetSettingsQuery } from "@/store/api";

type Mode = "test" | "assistant";

interface AssistantMessage {
  role: "agent" | "assistant";
  text: string;
}

const SUGGESTIONS = [
  "How many leads?",
  "Upcoming viewings",
  "Active listings",
  "Latest lead",
] as const;

/**
 * Floating chatbot inside the dashboard, two tabs:
 * - "Test as buyer": the real buyer chat against your own agency, no
 *   public link needed. Test conversations create real leads/viewings.
 * - "Assistant": answers about your leads, listings, viewings, analytics
 *   from your agency data only.
 */
export default function DashboardChat() {
  const store = useAppStore();
  const user = useAppSelector((state) => state.auth.user);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("assistant");
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      role: "assistant",
      text: "Ask about your leads, listings, or viewings. Short answers, your data only.",
    },
  ]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [failed, setFailed] = useState<{
    text: string;
    message: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Subdomain normally rides on the logged-in user; settings is the fallback.
  const { data: settings } = useGetSettingsQuery(undefined, {
    skip: Boolean(user?.subdomain),
  });
  const subdomain = user?.subdomain ?? settings?.subdomain ?? null;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, mode, open]);

  async function ask(question: string, appendAgent = true) {
    const text = question.trim();
    if (!text || pending) return;
    if (appendAgent) {
      setMessages((m) => [...m, { role: "agent", text }]);
    }
    setDraft("");
    setFailed(null);
    setPending(true);
    try {
      let res;
      try {
        res = await askAssistant(store, text);
      } catch (firstErr) {
        // One automatic retry, announced — most failures are hiccups.
        setRetrying(true);
        await new Promise((resolve) => setTimeout(resolve, 1200));
        try {
          res = await askAssistant(store, text);
        } catch {
          throw firstErr;
        } finally {
          setRetrying(false);
        }
      }
      setMessages((m) => [...m, { role: "assistant", text: res.reply }]);
    } catch (err) {
      // Keep the question in the thread and offer Retry — no retyping.
      setFailed({
        text,
        message:
          err instanceof Error
            ? err.message
            : "Something went wrong. Your question is kept above — tap Retry.",
      });
    } finally {
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(draft);
  }

  const tabClass = (active: boolean) =>
    `relative flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink ${
      active
        ? "font-bold text-white"
        : "font-semibold text-paper/65 hover:bg-paper/10 hover:text-paper"
    }`;
  // Selected = check + weight + fill, never colour alone. The slot is
  // reserved on both tabs so switching does not shift the labels.
  const tabCheck = (active: boolean) => (
    <span aria-hidden="true" className="relative z-10 w-4 shrink-0 text-center">
      {active ? "✓" : ""}
    </span>
  );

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
            aria-label="Dashboard chat"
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
            className="fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col overflow-hidden rounded-t-3xl border border-line bg-paper shadow-panel dark:border-deep dark:bg-abyss sm:inset-x-auto sm:bottom-24 sm:right-5 sm:h-[min(620px,calc(100dvh-8rem))] sm:w-[400px] sm:rounded-3xl"
          >
            <header className="border-b-2 border-brass/70 bg-gradient-to-br from-navy to-harbor px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <p className="font-bold text-paper">Dashboard chat</p>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close dashboard chat"
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-paper/25 bg-paper/10 px-3 py-1.5 text-sm font-semibold text-paper transition hover:bg-paper/20 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
                >
                  Close
                </button>
              </div>
              <div
                role="tablist"
                aria-label="Chat mode"
                className="mt-3 flex gap-1 rounded-2xl bg-abyss/40 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "assistant"}
                  onClick={() => setMode("assistant")}
                  className={tabClass(mode === "assistant")}
                >
                  {mode === "assistant" ? (
                    <motion.span
                      layoutId="dashboard-chat-tab"
                      transition={{ duration: 0.15, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-accent to-accent-deep shadow-glow"
                    />
                  ) : null}
                  {tabCheck(mode === "assistant")}
                  <span className="relative z-10">Assistant</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "test"}
                  onClick={() => setMode("test")}
                  className={tabClass(mode === "test")}
                >
                  {mode === "test" ? (
                    <motion.span
                      layoutId="dashboard-chat-tab"
                      transition={{ duration: 0.15, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-accent to-accent-deep shadow-glow"
                    />
                  ) : null}
                  {tabCheck(mode === "test")}
                  <span className="relative z-10">Test as buyer</span>
                </button>
              </div>
            </header>

            {mode === "test" ? (
              <>
                <p className="border-b border-brass/40 bg-brass/15 px-4 py-2.5 text-xs font-medium text-ink/80 dark:text-paper/80">
                  Test mode: this is the real buyer chat for your agency. Test
                  conversations appear in Leads and Viewings like real ones.
                </p>
                {subdomain ? (
                  <BuyerChat subdomain={subdomain} compact />
                ) : (
                  <p className="px-4 py-8 text-sm text-ink/70 dark:text-paper/70">
                    Your agency chat link is not set up yet. Check Settings,
                    then reopen this panel.
                  </p>
                )}
              </>
            ) : (
              <>
                <div
                  ref={listRef}
                  className="chat-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-6"
                  aria-live="polite"
                >
                  {messages.map((m, i) => (
                    <motion.div
                      key={i}
                      initial={{
                        opacity: 0,
                        y: 10,
                        clipPath: "inset(0 0 18% 0)",
                      }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        clipPath: "inset(0 0 0% 0)",
                      }}
                      transition={enterSpring}
                      className={
                        m.role === "agent"
                          ? "ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-r from-accent to-accent-deep px-3.5 py-2.5 text-sm font-medium text-white shadow-glow"
                          : "mr-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2.5 text-sm text-ink shadow-card dark:border-deep dark:bg-deep dark:text-paper"
                      }
                    >
                      {m.text}
                    </motion.div>
                  ))}
                  {pending ? (
                    <p
                      className="flex w-fit items-center gap-1.5 rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2.5 text-xs text-ink/60 shadow-card dark:border-deep dark:bg-deep dark:text-paper/60"
                      role="status"
                    >
                      <span>
                        {retrying
                          ? "Connection hiccup — retrying…"
                          : "Checking your data…"}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 animate-typing rounded-full bg-accent motion-reduce:animate-none"
                      />
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 animate-typing rounded-full bg-accent [animation-delay:150ms] motion-reduce:animate-none"
                      />
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 animate-typing rounded-full bg-accent [animation-delay:300ms] motion-reduce:animate-none"
                      />
                    </p>
                  ) : null}
                  {failed ? (
                    <div
                      role="alert"
                      className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 shadow-card dark:border-red-900/50 dark:bg-red-950/30"
                    >
                      <p className="text-sm font-medium text-red-800 dark:text-red-300">
                        {failed.message}
                      </p>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => void ask(failed.text, false)}
                        className="mt-2 inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:opacity-60"
                      >
                        Retry
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 px-4 pb-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={pending}
                      onClick={() => void ask(s)}
                      className="inline-flex min-h-[40px] items-center rounded-full border border-line bg-white px-4 py-1.5 text-xs font-semibold text-navy shadow-card transition hover:border-accent-ink active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:opacity-50 dark:border-deep dark:bg-deep dark:text-paper"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={onSubmit}
                  className="border-t border-line bg-paper/95 px-4 py-3 backdrop-blur dark:border-deep dark:bg-abyss/95"
                >
                  <div className="flex gap-2">
                    <label htmlFor="assistant-input" className="sr-only">
                      Ask the assistant
                    </label>
                    <input
                      id="assistant-input"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="How many leads?"
                      autoComplete="off"
                      className="min-h-[44px] min-w-0 flex-1 rounded-2xl border border-line bg-white px-3.5 py-2.5 text-base text-ink shadow-card placeholder:text-ink/40 transition focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-deep dark:text-paper dark:placeholder:text-paper/40"
                    />
                    <button
                      type="submit"
                      disabled={pending || !draft.trim()}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accent to-accent-deep px-4 py-2.5 font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:opacity-50"
                    >
                      <IconSwap iconKey={pending ? "asking" : "ask"}>
                        {pending ? (
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className="h-5 w-5 animate-spin motion-reduce:animate-none"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          >
                            <path d="M21 12a9 9 0 1 1-6.2-8.56" />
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
                            <path d="m22 2-7 20-4-9-9-4Z" />
                            <path d="M22 2 11 13" />
                          </svg>
                        )}
                      </IconSwap>
                      Ask
                    </button>
                  </div>
                </form>
              </>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? "Close dashboard chat" : "Open dashboard chat"}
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
