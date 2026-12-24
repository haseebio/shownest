"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PasswordField, TextField } from "@/components/Field";
import GoogleButton from "@/components/GoogleButton";
import { IconSwap } from "@/components/motion-primitives";
import { Eyebrow, primaryButtonClass } from "@/components/States";
import { setRefreshToken } from "@/lib/auth-storage";
import { parseApiError } from "@/lib/http";
import { useLoginMutation } from "@/store/api";
import { setSession } from "@/store/auth-slice";
import { useAppDispatch, useAppSelector } from "@/store";
import { useUiStore } from "@/store/ui";

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  google_denied:
    "Google sign-in was cancelled. You can try again or log in with email.",
  google_state_mismatch:
    "Google sign-in could not be verified. Please try again.",
  google_email_unverified:
    "Your Google email is not verified, so we cannot sign you in with it. Log in with email instead.",
  account_exists_use_password:
    "An account with this email already exists. Log in with your password instead of Google.",
  google_failed: "Google sign-in failed. Please try again.",
};

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const authStatus = useAppSelector((state) => state.auth.status);
  const pushToast = useUiStore((state) => state.pushToast);
  const [login, { isLoading }] = useLoginMutation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [wrongCredentials, setWrongCredentials] = useState(false);

  const googleError = searchParams.get("error");
  const googleErrorMessage = googleError
    ? (GOOGLE_ERROR_MESSAGES[googleError] ??
      "Google sign-in failed. Please try again.")
    : null;

  useEffect(() => {
    if (authStatus === "authenticated") router.replace("/dashboard");
  }, [authStatus, router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (!email.trim())
      errors.email = "Enter your email, e.g. you@agency.example.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      errors.email =
        "That email looks incomplete — it should look like you@agency.example.";
    if (!password) errors.password = "Enter your password to log in.";
    setFieldErrors(errors);
    setFormError(null);
    setWrongCredentials(false);
    if (Object.keys(errors).length > 0) return;

    try {
      const session = await login({
        email: email.trim(),
        password,
      }).unwrap();
      setRefreshToken(session.refreshToken);
      dispatch(
        setSession({ user: session.user, accessToken: session.accessToken }),
      );
      pushToast(`Welcome back, ${session.user.name}.`);
      router.push("/dashboard");
    } catch (error) {
      const parsed = parseApiError(error);
      const mapped: Record<string, string> = {};
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        mapped[field] = messages.join(" ");
      }
      setFieldErrors(mapped);
      if (parsed.code === "invalid_credentials") setWrongCredentials(true);
      else if (Object.keys(mapped).length === 0) setFormError(parsed.formError);
    }
  }

  return (
    <div className="w-full max-w-md">
      <Eyebrow>ShowNest</Eyebrow>
      <h1 className="mt-3 text-3xl font-bold text-navy dark:text-paper">
        Log in
      </h1>
      <p className="mt-2 text-sm text-ink/70 dark:text-paper/70">
        Open your agent dashboard and listings.
      </p>

      <div className="mt-7">
        <GoogleButton />
      </div>

      <div className="my-6 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line dark:bg-deep" />
        <span className="text-xs font-semibold uppercase tracking-wider text-ink/50 dark:text-paper/50">
          or with email
        </span>
        <span className="h-px flex-1 bg-line dark:bg-deep" />
      </div>

      {googleErrorMessage ? (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
        >
          {googleErrorMessage}
        </p>
      ) : null}
      {formError ? (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
        >
          {formError}
        </p>
      ) : null}

      {wrongCredentials ? (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900/50 dark:bg-red-950/30"
        >
          <p className="text-sm font-medium text-red-800 dark:text-red-200">
            Email or password is wrong. Check the password with the eye button,
            or create an account if you are new here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setWrongCredentials(false);
                setPassword("");
                document.getElementById("login-password")?.focus();
              }}
              className="min-h-[44px] rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-red-800 dark:text-red-200"
            >
              Try again
            </button>
            <Link
              href="/signup"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink"
            >
              Create an account
            </Link>
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setFieldErrors((prev) => ({ ...prev, email: "" }));
          }}
          error={fieldErrors.email}
          placeholder="you@agency.example"
        />
        <PasswordField
          id="login-password"
          label="Password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: "" }));
          }}
          error={fieldErrors.password}
        />
        <button
          type="submit"
          disabled={isLoading}
          className={`${primaryButtonClass} min-h-[52px] w-full px-7 py-3.5 text-center`}
        >
          <IconSwap iconKey={isLoading ? "loading" : "idle"}>
            {isLoading ? (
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
                <path d="M4 12h15m-6-7 7 7-7 7" />
              </svg>
            )}
          </IconSwap>
          {isLoading ? "Logging in…" : "Log in"}
        </button>
      </form>

      <p className="mt-6 text-sm text-ink/70 dark:text-paper/70">
        No account yet?{" "}
        <Link
          href="/signup"
          className="inline-flex min-h-[40px] items-center font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          Create one
        </Link>
      </p>
    </div>
  );
}
