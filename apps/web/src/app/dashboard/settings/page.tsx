"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ErrorState,
  Eyebrow,
  LoadingState,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/States";
import { IconSwap } from "@/components/motion-primitives";
import {
  AuditLogSection,
  LegacyImportSection,
  WeeklyReportSection,
} from "@/components/SettingsPhase4";
import { API_URL } from "@/lib/config";
import { parseApiError } from "@/lib/http";
import {
  useGetMeQuery,
  useGetSettingsQuery,
  useUpdateWhatsappSettingsMutation,
} from "@/store/api";
import { logout } from "@/store/auth-actions";
import { useAppDispatch } from "@/store";
import { useUiStore } from "@/store/ui";

function WhatsappSection() {
  const pushToast = useUiStore((state) => state.pushToast);
  const { data, isLoading, isError, error, refetch } = useGetSettingsQuery();
  const [updateWhatsapp, { isLoading: saving }] =
    useUpdateWhatsappSettingsMutation();
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const webhookRef = useRef<HTMLInputElement>(null);
  const webhookUrl = `${API_URL}/webhooks/whatsapp`;

  useEffect(() => {
    if (data?.whatsappPhoneNumberId) {
      setPhoneNumberId(data.whatsappPhoneNumberId);
    }
  }, [data?.whatsappPhoneNumberId]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSaveError(null);
    const trimmed = phoneNumberId.trim();
    if (!trimmed) {
      setSaveError("Enter your WhatsApp phone number ID first.");
      return;
    }
    try {
      await updateWhatsapp({ phoneNumberId: trimmed }).unwrap();
      pushToast("WhatsApp phone number ID saved.");
    } catch (err) {
      const parsed = parseApiError(err);
      setSaveError(
        parsed.status === 409
          ? "That phone number ID is already connected to another agency."
          : parsed.formError,
      );
    }
  }

  async function onCopyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      pushToast("Webhook URL copied.");
    } catch {
      webhookRef.current?.select();
      pushToast(
        "Copy blocked — the URL is selected, copy it manually.",
        "error",
      );
    }
  }

  return (
    <section
      aria-label="WhatsApp"
      className="mt-6 max-w-xl rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
    >
      <h2 className="text-lg font-bold text-navy dark:text-paper">WhatsApp</h2>
      <p className="mt-2 text-sm text-ink/70 dark:text-paper/70">
        Connect your WhatsApp Business number so buyers can chat, qualify, and
        book viewings on WhatsApp — leads land in your dashboard live.
      </p>

      {isLoading ? (
        <div className="mt-4">
          <LoadingState label="Loading WhatsApp settings…" />
        </div>
      ) : isError ? (
        <div className="mt-4">
          <ErrorState
            message={parseApiError(error).message}
            onRetry={() => void refetch()}
          />
        </div>
      ) : (
        <>
          <p className="mt-4 text-sm" role="status">
            <span
              aria-hidden="true"
              className={`mr-2 inline-block h-2 w-2 rounded-full ${
                data?.whatsappConfigured
                  ? "animate-pulse bg-green-500 motion-reduce:animate-none"
                  : "bg-amber-400"
              }`}
            />
            {data?.whatsappConfigured
              ? "WhatsApp is configured for your agency."
              : "WhatsApp is not connected yet."}
          </p>

          <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-ink/70 dark:text-paper/70">
            <li>
              In your Meta app, open <strong>WhatsApp → API setup</strong>.
            </li>
            <li>
              Copy the <strong>Phone number ID</strong> shown there and paste it
              below.
            </li>
            <li>
              In Meta webhook settings, use the webhook URL below and the verify
              token your server admin set (the same value as the server&apos;s
              WhatsApp verify token).
            </li>
          </ol>

          <form onSubmit={onSave} className="mt-5">
            <label
              htmlFor="whatsapp-phone-number-id"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Phone number ID
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="whatsapp-phone-number-id"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 123456789012345"
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-line bg-paper px-3.5 py-2.5 font-mono text-sm text-navy focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper"
              />
              <button
                type="submit"
                disabled={saving}
                className={primaryButtonClass}
              >
                <IconSwap iconKey={saving ? "loading" : "idle"}>
                  {saving ? (
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                      className="h-5 w-5 animate-spin motion-reduce:animate-none"
                    >
                      <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="currentColor"
                        strokeWidth={2.5}
                        className="opacity-30"
                      />
                      <path
                        d="M21 12a9 9 0 0 0-9-9"
                        stroke="currentColor"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="h-5 w-5"
                    >
                      <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
                    </svg>
                  )}
                </IconSwap>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
            {saveError ? (
              <p
                role="alert"
                className="mt-3 text-sm font-medium text-red-700 dark:text-red-300"
              >
                {saveError}
              </p>
            ) : null}
          </form>

          <div className="mt-5">
            <label
              htmlFor="whatsapp-webhook-url"
              className="mb-1 block text-sm font-semibold text-navy dark:text-paper"
            >
              Webhook URL (paste into Meta)
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="whatsapp-webhook-url"
                ref={webhookRef}
                type="text"
                readOnly
                value={webhookUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="min-h-[44px] flex-1 rounded-xl border border-line bg-paper px-3.5 py-2.5 font-mono text-sm text-navy focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper"
              />
              <button
                type="button"
                onClick={onCopyWebhook}
                className={secondaryButtonClass}
              >
                Copy URL
              </button>
            </div>
          </div>

          <p className="mt-4 text-sm text-ink/60 dark:text-paper/60">
            Honest note: saving the phone number ID here is only half the setup.
            Live WhatsApp also needs the WhatsApp access token set on the server
            by whoever runs ShowNest — until then, messages will not flow.
          </p>
        </>
      )}
    </section>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const pushToast = useUiStore((state) => state.pushToast);
  const { data, isLoading, isError, error, refetch } = useGetMeQuery();
  const [origin, setOrigin] = useState("");
  const chatLinkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const chatLink =
    data?.user.subdomain && origin
      ? `${origin}/chat/${data.user.subdomain}`
      : null;

  async function onCopyChatLink() {
    if (!chatLink) return;
    try {
      await navigator.clipboard.writeText(chatLink);
      pushToast("Chat link copied.");
    } catch {
      // Clipboard blocked (permissions/insecure context): select for manual copy.
      chatLinkRef.current?.select();
      pushToast(
        "Copy blocked — the link is selected, copy it manually.",
        "error",
      );
    }
  }

  async function onLogout() {
    await logout(dispatch);
    pushToast("Logged out.");
    router.replace("/login");
  }

  return (
    <div>
      <Eyebrow>Settings</Eyebrow>
      <h1 className="mt-2 text-3xl font-bold text-navy dark:text-paper">
        Settings
      </h1>

      <section
        aria-label="Your account"
        className="mt-8 max-w-xl rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Your account
        </h2>
        {isLoading ? (
          <div className="mt-4">
            <LoadingState label="Loading your account…" />
          </div>
        ) : isError || !data ? (
          <div className="mt-4">
            <ErrorState
              message={parseApiError(error).message}
              onRetry={() => void refetch()}
            />
          </div>
        ) : (
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="font-semibold text-ink/60 dark:text-paper/60">
                Name
              </dt>
              <dd className="text-right font-medium">{data.user.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="font-semibold text-ink/60 dark:text-paper/60">
                Email
              </dt>
              <dd className="break-all text-right font-medium">
                {data.user.email}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="font-semibold text-ink/60 dark:text-paper/60">
                Role
              </dt>
              <dd className="text-right font-medium capitalize">
                {data.user.role}
              </dd>
            </div>
          </dl>
        )}

        <div className="mt-6 border-t border-line pt-5 dark:border-deep">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-red-300 bg-white px-5 py-2.5 text-sm font-semibold text-red-700 transition duration-150 hover:bg-red-50 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-red-900/60 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-950/30"
          >
            Log out
          </button>
          <p className="mt-2 text-sm text-ink/60 dark:text-paper/60">
            Logging out revokes your session on the server, not just in this
            browser.
          </p>
        </div>
      </section>

      <section
        aria-label="Your public chat link"
        className="mt-6 max-w-xl rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow duration-200 hover:shadow-lift dark:border-deep dark:bg-deep/60"
      >
        <h2 className="text-lg font-bold text-navy dark:text-paper">
          Your public chat link
        </h2>
        <p className="mt-2 text-sm text-ink/70 dark:text-paper/70">
          Share this link wherever buyers find you. They chat with the
          assistant, get matched listings, and land in your leads — qualified
          and scored.
        </p>
        {isLoading ? (
          <div className="mt-4">
            <LoadingState label="Loading your chat link…" />
          </div>
        ) : chatLink ? (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <label htmlFor="chat-link" className="sr-only">
                Public chat link
              </label>
              <input
                id="chat-link"
                ref={chatLinkRef}
                type="text"
                readOnly
                value={chatLink}
                onFocus={(e) => e.currentTarget.select()}
                className="min-h-[44px] w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 font-mono text-sm text-navy focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-ink/40 dark:border-deep dark:bg-abyss dark:text-paper"
              />
            </div>
            <button
              type="button"
              onClick={onCopyChatLink}
              className={secondaryButtonClass}
            >
              Copy link
            </button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink/70 dark:text-paper/70">
            Your chat link will appear here once your agency link is set up.
          </p>
        )}
      </section>

      <WhatsappSection />

      <WeeklyReportSection />

      <LegacyImportSection />

      <AuditLogSection />
    </div>
  );
}
