"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { motion } from "motion/react";
import { IconSwap, enterSpring } from "@/components/motion-primitives";
import { DemoBadge } from "@/components/Badges";
import { primaryButtonClass } from "@/components/States";
import ThemeToggle from "@/components/ThemeToggle";
import {
  getStoredSessionId,
  sendChatMessage,
  storeSessionId,
} from "@/lib/chat";
import {
  PURPOSE_LABELS,
  TYPE_LABELS,
  formatPrice,
  isDemoListing,
} from "@/lib/format";
import type { MatchedListing } from "@/lib/types";

interface Bubble {
  id: number;
  role: "buyer" | "ai";
  text: string;
  listings?: MatchedListing[];
  listingsAreClosest?: boolean;
}

const GREETING =
  "Hi there! Are you looking to buy or rent? Tell me the area and budget you have in mind, and I'll pull up matching listings.";

// Fallback cue for older api responses without askContact. Current api
// sets askContact and the reply text does not repeat the ask (one ask).
const ASKS_FOR_CONTACT =
  /(phone|mobile|whatsapp).{0,20}number|your (phone|mobile|contact|number)|contact (details|info)|reach you|call you/i;

const contactInputClass =
  "min-h-[44px] w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-base text-ink shadow-card placeholder:text-ink/40 transition focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper dark:placeholder:text-paper/40";

function ListingCard({ listing }: { listing: MatchedListing }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = listing.photos?.[0];
  const facts = [
    TYPE_LABELS[listing.type],
    PURPOSE_LABELS[listing.purpose],
    listing.beds != null ? `${listing.beds} bed` : null,
    listing.baths != null ? `${listing.baths} bath` : null,
  ].filter(Boolean);
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-white shadow-card dark:border-deep dark:bg-deep">
      {photo && !photoFailed ? (
        // Agent-supplied/uploaded photo: plain img, hide cleanly on error.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt={`${listing.title} photo`}
          loading="lazy"
          onError={() => setPhotoFailed(true)}
          className="aspect-[16/9] w-full object-cover"
        />
      ) : null}
      <div className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="font-semibold text-navy dark:text-paper">
            {listing.title}
          </h3>
          {isDemoListing(listing.title) ? <DemoBadge /> : null}
        </div>
        <p className="mt-0.5 text-sm text-ink/70 dark:text-paper/70">
          {listing.area}, {listing.city}
        </p>
        <p className="mt-2 font-bold text-navy dark:text-paper">
          {formatPrice(listing)}
        </p>
        <p className="mt-1 text-sm text-ink/60 dark:text-paper/60">
          {facts.join(" · ")}
        </p>
      </div>
    </article>
  );
}

export default function BuyerChat({
  subdomain,
  compact = false,
}: {
  subdomain: string;
  /** Embedded in the landing-page chatbot panel instead of a full page. */
  compact?: boolean;
}) {
  const idPrefix = compact ? "widget-chat" : "chat";
  const [messages, setMessages] = useState<Bubble[]>([
    { id: 0, role: "ai", text: GREETING },
  ]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [exchanges, setExchanges] = useState(0);
  const [agencyNotFound, setAgencyNotFound] = useState(false);
  const [failed, setFailed] = useState<{
    text: string;
    message: string;
  } | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [showContact, setShowContact] = useState(false);
  const [contactCaptured, setContactCaptured] = useState(false);
  const [contactDismissed, setContactDismissed] = useState(false);

  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Resume the same server session after a refresh (per tab, per agency).
  useEffect(() => {
    setSessionId(getStoredSessionId(subdomain));
  }, [subdomain]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [messages, pending, showContact, failed]);

  const contactReady =
    showContact &&
    !contactCaptured &&
    Boolean(contactName.trim() || contactPhone.trim() || contactEmail.trim());

  async function send(text: string, appendBuyer: boolean) {
    if (pending) return;
    if (appendBuyer) {
      setMessages((prev) => [
        ...prev,
        { id: nextId.current++, role: "buyer", text },
      ]);
    }
    setPending(true);
    setFailed(null);

    const includeContact = contactReady;
    const payload = {
      ...(sessionId ? { sessionId } : {}),
      message: text,
      ...(includeContact && contactName.trim()
        ? { name: contactName.trim() }
        : {}),
      ...(includeContact && contactPhone.trim()
        ? { phone: contactPhone.trim() }
        : {}),
      ...(includeContact && contactEmail.trim()
        ? { email: contactEmail.trim() }
        : {}),
    };
    let result = await sendChatMessage(subdomain, payload);
    if (
      !result.ok &&
      (result.status === null || result.status === 429 || result.status >= 500)
    ) {
      // One automatic retry for connection/server hiccups, said out loud
      // so the buyer knows what is happening. The typed message stays in
      // the conversation either way.
      setRetrying(true);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      result = await sendChatMessage(subdomain, payload);
      setRetrying(false);
    }
    setPending(false);

    if (!result.ok) {
      if (result.code === "tenant_not_found" || result.status === 404) {
        setAgencyNotFound(true);
      } else {
        setFailed({ text, message: result.message });
      }
      return;
    }

    const { data } = result;
    setSessionId(data.sessionId);
    storeSessionId(subdomain, data.sessionId);
    setMessages((prev) => [
      ...prev,
      {
        id: nextId.current++,
        role: "ai",
        text: data.reply,
        listings: data.matchedListings,
        listingsAreClosest: data.matchedAreClosest,
      },
    ]);

    const nextExchanges = exchanges + 1;
    setExchanges(nextExchanges);

    if (includeContact) {
      setContactCaptured(true);
      setShowContact(false);
    } else if (
      !contactCaptured &&
      !contactDismissed &&
      (data.askContact ??
        (ASKS_FOR_CONTACT.test(data.reply) ||
          data.qualification.complete ||
          nextExchanges >= 3))
    ) {
      setShowContact(true);
    }
    inputRef.current?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text && !contactReady) return;
    setInput("");
    void send(text || "Here are my contact details.", true);
  }

  function onSendContact() {
    if (!contactReady) return;
    void send("Here are my contact details.", true);
  }

  if (agencyNotFound && compact) {
    return (
      <div className="flex flex-1 items-center justify-center px-5 py-10">
        <div
          role="alert"
          className="w-full rounded-2xl border border-dashed border-line bg-white/60 px-5 py-8 text-center shadow-card dark:border-deep dark:bg-deep/40"
        >
          <p className="text-base font-semibold text-navy dark:text-paper">
            This chat isn&rsquo;t active
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink/70 dark:text-paper/70">
            That agency code doesn&rsquo;t exist or is no longer available.
            Check the code with the agency and try again.
          </p>
        </div>
      </div>
    );
  }

  if (agencyNotFound) {
    return (
      <main className="flex min-h-0 w-full flex-1 flex-col px-5 py-6">
        <div className="flex items-center justify-between">
          <p className="text-xl font-bold text-navy dark:text-paper">
            Show<span className="text-accent-ink">Nest</span>
          </p>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-12">
          <div
            role="alert"
            className="w-full rounded-2xl border border-dashed border-line bg-white/60 px-5 py-10 text-center shadow-card dark:border-deep dark:bg-deep/40"
          >
            <p className="text-lg font-semibold text-navy dark:text-paper">
              This chat link isn&rsquo;t active
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink/70 dark:text-paper/70">
              The agency link you opened doesn&rsquo;t exist or is no longer
              available. Check the link with the agency and try again.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const body = (
    <>
      {compact ? null : (
        <header className="-mx-4 flex items-start justify-between gap-4 border-b-2 border-brass/70 bg-gradient-to-br from-navy to-harbor px-4 py-5 shadow-card sm:-mx-5 sm:px-5">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-paper/70">
              Property chat
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-paper">
              Find your next home
            </h1>
            <p className="mt-1 text-sm text-paper/75">
              Tell the assistant what you&rsquo;re looking for — it matches
              listings and passes your details to the agency.
            </p>
          </div>
          <ThemeToggle />
        </header>
      )}

      <div
        ref={scrollRef}
        className="chat-scroll min-h-0 flex-1 overflow-y-auto py-6 pr-1"
        aria-label="Conversation"
      >
        <div aria-live="polite" className="flex flex-col gap-3">
          {messages.map((message) =>
            message.role === "buyer" ? (
              <motion.div
                key={message.id}
                initial={{
                  opacity: 0,
                  y: 10,
                  scale: 0.98,
                  clipPath: "inset(0 0 18% 0)",
                }}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  clipPath: "inset(0 0 0% 0)",
                }}
                transition={enterSpring}
                className="flex justify-end"
              >
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-r from-accent to-accent-deep px-4 py-2.5 font-medium text-white shadow-glow sm:max-w-[75%]">
                  <span className="sr-only">You: </span>
                  {message.text}
                </p>
              </motion.div>
            ) : (
              <motion.div
                key={message.id}
                initial={{ opacity: 0, y: 10, clipPath: "inset(0 0 18% 0)" }}
                animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
                transition={enterSpring}
                className="flex flex-col items-start gap-2"
              >
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-line bg-white px-4 py-2.5 text-ink shadow-card dark:border-deep dark:bg-deep dark:text-paper sm:max-w-[75%]">
                  <span className="sr-only">Assistant: </span>
                  {message.text}
                </p>
                {message.listings && message.listings.length > 0 ? (
                  <>
                    {message.listingsAreClosest ? (
                      <p className="rounded-full border border-brass/50 bg-brass/15 px-3 py-1 text-sm font-semibold text-brass-ink">
                        Closest options — no exact match:
                      </p>
                    ) : null}
                    <ul
                      aria-label="Matching listings"
                      className="grid w-full max-w-[85%] gap-2 sm:max-w-[75%]"
                    >
                      {message.listings.map((listing, index) => (
                        <motion.li
                          key={listing.id}
                          initial={{
                            opacity: 0,
                            y: 14,
                            clipPath: "inset(0 0 24% 0)",
                          }}
                          animate={{
                            opacity: 1,
                            y: 0,
                            clipPath: "inset(0 0 0% 0)",
                          }}
                          transition={{ ...enterSpring, delay: index * 0.07 }}
                        >
                          <ListingCard listing={listing} />
                        </motion.li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </motion.div>
            ),
          )}

          {pending ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={enterSpring}
              className="flex justify-start"
              role="status"
            >
              <p className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-line bg-white px-4 py-3 shadow-card dark:border-deep dark:bg-deep">
                <span className="sr-only">
                  {retrying
                    ? "Connection hiccup, retrying"
                    : "Assistant is typing"}
                </span>
                {retrying ? (
                  <span className="text-sm text-ink/70 dark:text-paper/70">
                    Connection hiccup — retrying…
                  </span>
                ) : null}
                <span
                  aria-hidden="true"
                  className="h-2 w-2 animate-typing rounded-full bg-accent motion-reduce:animate-none"
                />
                <span
                  aria-hidden="true"
                  className="h-2 w-2 animate-typing rounded-full bg-accent [animation-delay:150ms] motion-reduce:animate-none"
                />
                <span
                  aria-hidden="true"
                  className="h-2 w-2 animate-typing rounded-full bg-accent [animation-delay:300ms] motion-reduce:animate-none"
                />
              </p>
            </motion.div>
          ) : null}
        </div>

        {failed ? (
          <motion.div
            role="alert"
            initial={{ opacity: 0, y: 8, clipPath: "inset(0 0 20% 0)" }}
            animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
            transition={enterSpring}
            className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 shadow-card dark:border-red-900/50 dark:bg-red-950/30"
          >
            <p className="text-sm font-medium text-red-800 dark:text-red-300">
              {failed.message}
            </p>
            <button
              type="button"
              onClick={() => void send(failed.text, false)}
              disabled={pending}
              className="mt-2 inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              Retry sending
            </button>
          </motion.div>
        ) : null}
      </div>

      {showContact && !contactCaptured ? (
        <motion.section
          aria-label="Your contact details"
          initial={{ opacity: 0, y: 12, clipPath: "inset(0 0 16% 0)" }}
          animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
          transition={enterSpring}
          className="mb-3 rounded-2xl border border-line border-t-2 border-t-brass/70 bg-white p-4 shadow-card dark:border-deep dark:border-t-brass/70 dark:bg-deep"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold text-navy dark:text-paper">
                So the agent can reach you
              </h2>
              <p className="mt-0.5 text-sm text-ink/70 dark:text-paper/70">
                Add any one of these — name, phone/WhatsApp, or email — and
                it&rsquo;s sent with your next message. The rest are optional.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowContact(false);
                setContactDismissed(true);
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-3 py-1 text-sm font-semibold text-ink/60 underline-offset-2 transition hover:underline active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper/60"
            >
              Not now
            </button>
          </div>
          <div className={`mt-3 grid gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
            <div>
              <label
                htmlFor={`${idPrefix}-contact-name`}
                className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
              >
                Your name (optional)
              </label>
              <input
                id={`${idPrefix}-contact-name`}
                type="text"
                autoComplete="name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Full name"
                className={contactInputClass}
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-contact-phone`}
                className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
              >
                Phone / WhatsApp (optional)
              </label>
              <input
                id={`${idPrefix}-contact-phone`}
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+971 50 000 0000"
                className={contactInputClass}
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-contact-email`}
                className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
              >
                Email (optional)
              </label>
              <input
                id={`${idPrefix}-contact-email`}
                type="email"
                autoComplete="email"
                inputMode="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="you@example.com"
                className={contactInputClass}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onSendContact}
            disabled={!contactReady || pending}
            aria-describedby={
              !contactReady && !pending ? `${idPrefix}-contact-hint` : undefined
            }
            className={`${primaryButtonClass} mt-3`}
          >
            {pending ? "Sending…" : "Send contact details"}
          </button>
          {!contactReady && !pending ? (
            <p
              id={`${idPrefix}-contact-hint`}
              className="mt-2 text-sm text-ink/60 dark:text-paper/60"
            >
              Fill in any one field above and this button unlocks.
            </p>
          ) : null}
        </motion.section>
      ) : null}

      <form
        onSubmit={onSubmit}
        aria-label="Send a message"
        className="border-t border-line bg-paper/95 py-3 backdrop-blur dark:border-deep dark:bg-abyss/95"
      >
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label htmlFor={`${idPrefix}-message`} className="sr-only">
              Your message
            </label>
            <textarea
              id={`${idPrefix}-message`}
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Buy or rent? Area, budget…"
              enterKeyHint="send"
              className="max-h-32 min-h-[44px] w-full resize-none rounded-2xl border border-line bg-white px-3.5 py-2.5 text-base text-ink shadow-card placeholder:text-ink/40 transition focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-deep dark:text-paper dark:placeholder:text-paper/40"
            />
          </div>
          <button
            type="submit"
            disabled={pending || (!input.trim() && !contactReady)}
            className={`${primaryButtonClass} min-h-[44px] min-w-[44px] shrink-0`}
          >
            <IconSwap iconKey={pending ? "sending" : "send"}>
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
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-ink/50 dark:text-paper/50">
          Powered by ShowNest
        </p>
      </form>
    </>
  );

  if (compact) {
    return <div className="flex min-h-0 flex-1 flex-col px-4">{body}</div>;
  }
  return (
    <main className="flex min-h-0 w-full flex-1 flex-col px-4 sm:px-5">
      {body}
    </main>
  );
}
