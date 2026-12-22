import type { Metadata } from "next";
import Link from "next/link";
import ChatWidget from "@/components/ChatWidget";
import LandingHeader from "@/components/LandingHeader";
import { Reveal } from "@/components/motion-primitives";
import { Eyebrow, primaryButtonClass } from "@/components/States";
import { SITE_URL } from "@/lib/config";

const TITLE = "ShowNest — WhatsApp lead qualification for Dubai agents";
const DESCRIPTION =
  "ShowNest for Dubai real-estate agents: AI lead qualification, viewing booking, and a live dashboard. All four phases are live now — listings, AI qualification, WhatsApp viewing booking, analytics, and an embeddable widget.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    siteName: "ShowNest",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: TITLE,
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true },
};

// Structured data mirrors the visible page. No ratings, no prices —
// neither exists yet, and inventing them would be a false claim.
const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "ShowNest",
    url: SITE_URL,
    description:
      "ShowNest is a platform being built for Dubai real-estate agents: WhatsApp AI qualification, viewing booking, and a live agent dashboard.",
    founder: {
      "@type": "Person",
      name: "Muhammad Haseeb Ur Rehman",
      url: "https://haseebio-portfolio.netlify.app",
    },
    sameAs: [
      "https://haseebio-portfolio.netlify.app",
      "https://www.linkedin.com/in/haseebio",
      "https://github.com/haseebio",
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "ShowNest",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: SITE_URL,
    description:
      "Agent dashboard, listings, AI buyer qualification, and WhatsApp viewing booking for Dubai real-estate agents.",
  },
];

const faqs = [
  {
    question: "What is ShowNest?",
    answer:
      "ShowNest is a platform for Dubai real-estate agents. The full product turns a WhatsApp enquiry into a qualified viewing: an AI assistant asks the buyer about budget, timeline, area, and intent, answers questions from the agent's listings, and books a viewing the agent sees live on a dashboard. All four phases are live now: listings, the agent dashboard, AI qualification through a public chat link and WhatsApp, viewing booking, reminders, a live pipeline, analytics with weekly PDF reports, and an embeddable website widget. The next step is a pilot with real agents.",
  },
  {
    question: "What is live today?",
    answer:
      "All four phases are live: agent accounts, listings, the dashboard, a public buyer chat link and embeddable widget, WhatsApp qualification and viewing booking with automated reminders and follow-ups, lead scoring, no-show risk, live updates, analytics, market stats, and weekly PDF reports. Nothing on this page claims a feature is live before it is.",
  },
  {
    question: "Why do Dubai agents lose expensive leads?",
    answer:
      "Slow first replies and no follow-up. In our research, a Dubai real-estate lead costs AED 525–591 on average, and 0 of 10 Dubai agencies replied within 10 minutes in our research. A lead that expensive deserves an instant, qualified response — that is the gap ShowNest is being built to close.",
  },
  {
    question: "Who is ShowNest for?",
    answer:
      "Single agents and small agencies in Dubai who get buyer enquiries on WhatsApp and lose deals to slow replies. Buyers never install an app or create an account — they just message on WhatsApp, which is where they already are.",
  },
  {
    question: "What does ShowNest cost?",
    answer:
      "There is no public pricing yet. ShowNest is in its pilot-building stage: All four phases are live, and pricing will be set with the first pilot agents rather than invented on a landing page. You can create an account and use the dashboard and AI chat today.",
  },
];

export default function LandingPage() {
  return (
    <>
      {jsonLd.map((entry) => (
        <script
          key={entry["@type"]}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(entry).replace(/</g, "\\u003c"),
          }}
        />
      ))}

      <LandingHeader />

      <main>
        <section className="relative overflow-hidden bg-gradient-to-br from-navy via-harbor to-navy">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-accent/25 blur-3xl"
          />
          <div className="relative mx-auto w-full max-w-6xl px-5 pb-20 pt-16 sm:pt-24">
            <p className="animate-mask-reveal font-mono text-xs font-semibold uppercase tracking-[0.2em] text-brass">
              For Dubai real-estate agents
            </p>
            <h1 className="mt-4 max-w-3xl animate-mask-reveal text-4xl font-bold leading-[1.05] tracking-tight text-paper [animation-delay:80ms] sm:text-6xl">
              Turn WhatsApp enquiries into booked viewings
            </h1>
            <p className="mt-5 max-w-2xl animate-mask-reveal text-lg text-paper/85 [animation-delay:160ms]">
              ShowNest is being built so a buyer enquiry on WhatsApp gets an
              instant, qualified response — budget, timeline, area, intent — and
              lands on your dashboard as a booked viewing, not a lost chat.
            </p>
            <p className="mt-3 max-w-2xl animate-mask-reveal text-base text-paper/65 [animation-delay:240ms]">
              All four phases are live now: listings, dashboard, AI
              qualification, WhatsApp viewing booking, analytics, and an
              embeddable widget. Next step: a pilot with real agents.
            </p>
            <div className="mt-8 flex animate-mask-reveal flex-wrap gap-3 [animation-delay:320ms]">
              <Link
                href="/signup"
                className={`${primaryButtonClass} min-h-[52px] px-7 py-3.5`}
              >
                Create your account
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[52px] items-center rounded-xl border border-paper/30 px-7 py-3.5 text-sm font-semibold text-paper transition duration-150 hover:border-brass active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
              >
                Log in to the dashboard
              </Link>
            </div>
          </div>
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-brass/70 to-transparent"
          />
        </section>

        <section
          aria-labelledby="problem-heading"
          className="border-y border-line bg-white/60 dark:border-deep dark:bg-deep/40"
        >
          <div className="mx-auto w-full max-w-6xl px-5 py-14">
            <Eyebrow>The problem</Eyebrow>
            <h2
              id="problem-heading"
              className="mt-3 text-3xl font-bold text-navy dark:text-paper"
            >
              Why do Dubai agents lose expensive leads?
            </h2>
            <p className="mt-4 max-w-3xl text-ink/80 dark:text-paper/80">
              Because the first reply comes too late and follow-up never
              happens. In our research, a Dubai real-estate lead costs{" "}
              <strong className="tabular-nums text-navy dark:text-paper">
                AED 525–591 on average
              </strong>
              , and{" "}
              <strong className="tabular-nums text-navy dark:text-paper">
                0 of 10 Dubai agencies replied within 10 minutes in our research
              </strong>
              . The buyer messages three agents; the one who answers first, with
              the right questions, gets the viewing.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="live-heading"
          className="mx-auto w-full max-w-6xl px-5 py-14"
        >
          <Eyebrow>Honest status</Eyebrow>
          <h2
            id="live-heading"
            className="mt-3 text-3xl font-bold text-navy dark:text-paper"
          >
            What is live today, and what is on the roadmap?
          </h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            <Reveal delay={0.0} className="h-full">
              <article className="h-full rounded-2xl border border-line bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lift dark:border-deep dark:bg-deep/60">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-green-700 dark:text-green-300">
                  Phase 1 · Live now
                </p>
                <h3 className="mt-2 text-xl font-bold text-navy dark:text-paper">
                  Listings + agent dashboard
                </h3>
                <p className="mt-2 text-sm text-ink/75 dark:text-paper/75">
                  Agent accounts with email and Google sign-in, listings with
                  photos, filters and statuses, and a dashboard with real
                  counts. This is the foundation everything else plugs into.
                </p>
              </article>
            </Reveal>
            <Reveal delay={0.08} className="h-full">
              <article className="h-full rounded-2xl border border-line bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lift dark:border-deep dark:bg-deep/60">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-green-700 dark:text-green-300">
                  Phase 2 · Live now
                </p>
                <h3 className="mt-2 text-xl font-bold text-navy dark:text-paper">
                  AI qualification brain
                </h3>
                <p className="mt-2 text-sm text-ink/75 dark:text-paper/75">
                  An AI assistant on your public chat link that answers buyer
                  questions from your listings, qualifies every enquiry —
                  budget, timeline, area, buy or rent — scores the lead, and
                  shows you the full transcript.
                </p>
              </article>
            </Reveal>
            <Reveal delay={0.16} className="h-full">
              <article className="h-full rounded-2xl border border-line bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lift dark:border-deep dark:bg-deep/60">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-green-700 dark:text-green-300">
                  Phase 3 · Live now
                </p>
                <h3 className="mt-2 text-xl font-bold text-navy dark:text-paper">
                  WhatsApp + viewing booking
                </h3>
                <p className="mt-2 text-sm text-ink/75 dark:text-paper/75">
                  The full loop on WhatsApp: enquiry, qualification, viewing
                  booked with no-show risk, reminders and follow-ups — watched
                  live on your dashboard.
                </p>
              </article>
            </Reveal>
            <Reveal delay={0.24} className="h-full">
              <article className="h-full rounded-2xl border border-line bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lift dark:border-deep dark:bg-deep/60">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-green-700 dark:text-green-300">
                  Phase 4 · Live now
                </p>
                <h3 className="mt-2 text-xl font-bold text-navy dark:text-paper">
                  Analytics + polish
                </h3>
                <p className="mt-2 text-sm text-ink/75 dark:text-paper/75">
                  Pipeline analytics, weekly PDF reports, market stats, an
                  embeddable website widget, legacy import, and audit logging.
                </p>
              </article>
            </Reveal>
          </div>
        </section>

        <section
          aria-labelledby="loop-heading"
          className="border-y border-line bg-white/60 dark:border-deep dark:bg-deep/40"
        >
          <div className="mx-auto w-full max-w-6xl px-5 py-14">
            <Eyebrow>The full loop</Eyebrow>
            <h2
              id="loop-heading"
              className="mt-3 text-3xl font-bold text-navy dark:text-paper"
            >
              How will ShowNest work end to end?
            </h2>
            <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [
                  "1. Buyer messages",
                  "A buyer asks about your listing on WhatsApp. No app, no account for them.",
                ],
                [
                  "2. AI qualifies",
                  "Budget, timeline, area, and intent — asked instantly, answered from your listing details.",
                ],
                [
                  "3. Viewing booked",
                  "The buyer picks a time. You see the qualified viewing on your dashboard, live.",
                ],
                [
                  "4. Follow-up happens",
                  "Reminders before the viewing and follow-ups after — automatic, not forgotten.",
                ],
              ].map(([title, body]) => (
                <li
                  key={title}
                  className="rounded-2xl border border-line bg-paper p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift dark:border-deep dark:bg-abyss"
                >
                  <h3 className="font-bold text-navy dark:text-paper">
                    {title}
                  </h3>
                  <p className="mt-1.5 text-sm text-ink/75 dark:text-paper/75">
                    {body}
                  </p>
                </li>
              ))}
            </ol>
            <p className="mt-5 text-sm text-ink/60 dark:text-paper/60">
              The full loop is live today: chat link and WhatsApp both run it
              end to end.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="faq-heading"
          className="mx-auto w-full max-w-6xl px-5 py-14"
        >
          <Eyebrow>Questions</Eyebrow>
          <h2
            id="faq-heading"
            className="mt-3 text-3xl font-bold text-navy dark:text-paper"
          >
            Frequently asked questions
          </h2>
          <div className="mt-8 space-y-8">
            {faqs.map((faq) => (
              <Reveal key={faq.question} className="max-w-3xl">
                <article>
                  <h3 className="text-xl font-bold text-navy dark:text-paper">
                    {faq.question}
                  </h3>
                  <p className="mt-2 text-ink/80 dark:text-paper/80">
                    {faq.answer}
                  </p>
                </article>
              </Reveal>
            ))}
          </div>
          <div className="relative mt-12 overflow-hidden rounded-3xl bg-gradient-to-br from-navy to-harbor px-6 py-10 shadow-panel sm:px-10">
            <span
              aria-hidden="true"
              className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-brass/80 to-transparent"
            />
            <h2 className="text-2xl font-bold text-paper">
              Start with the full platform today
            </h2>
            <p className="mt-2 max-w-2xl text-paper/80">
              Create your account, add your first listing, share your chat link,
              and watch qualified leads land on your dashboard.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className={`${primaryButtonClass} min-h-[52px] px-7 py-3.5`}
              >
                Create your account
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[52px] items-center rounded-xl border border-paper/30 px-7 py-3.5 text-sm font-semibold text-paper transition duration-150 hover:border-brass active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
              >
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line dark:border-deep">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 py-8 text-sm text-ink/70 dark:text-paper/70 sm:flex-row sm:items-center sm:justify-between">
          <p>
            ShowNest · Phases 1–4 live (AI chat, WhatsApp booking, analytics) ·
            Built by{" "}
            <a
              href="https://haseebio-portfolio.netlify.app"
              className="font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
            >
              Muhammad Haseeb Ur Rehman
            </a>
          </p>
          <nav aria-label="Footer" className="flex gap-4">
            <Link
              href="/login"
              className="inline-flex min-h-[40px] items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="inline-flex min-h-[40px] items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
            >
              Create account
            </Link>
          </nav>
        </div>
      </footer>

      <ChatWidget />
    </>
  );
}
