"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { TextField } from "@/components/Field";
import GoogleButton from "@/components/GoogleButton";
import { IconSwap } from "@/components/motion-primitives";
import { Eyebrow, primaryButtonClass } from "@/components/States";
import { setRefreshToken } from "@/lib/auth-storage";
import { parseApiError } from "@/lib/http";
import { useSignupMutation } from "@/store/api";
import { setSession } from "@/store/auth-slice";
import { useAppDispatch, useAppSelector } from "@/store";
import { useUiStore } from "@/store/ui";

export default function SignupForm() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const authStatus = useAppSelector((state) => state.auth.status);
  const pushToast = useUiStore((state) => state.pushToast);
  const [signup, { isLoading }] = useSignupMutation();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agencyName, setAgencyName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus === "authenticated") router.replace("/dashboard");
  }, [authStatus, router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = "Your name is required.";
    else if (name.trim().length > 100)
      errors.name = "Name must be 100 characters or fewer.";
    if (!email.trim()) errors.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      errors.email =
        "That email looks incomplete — it should look like you@agency.example.";
    if (password.length < 8)
      errors.password = "Password must be at least 8 characters.";
    else if (new TextEncoder().encode(password).length > 72)
      errors.password = "Password must be at most 72 bytes.";
    if (agencyName.trim().length > 100)
      errors.agencyName = "Agency name must be 100 characters or fewer.";
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    try {
      const session = await signup({
        name: name.trim(),
        email: email.trim(),
        password,
        ...(agencyName.trim() ? { agencyName: agencyName.trim() } : {}),
      }).unwrap();
      setRefreshToken(session.refreshToken);
      dispatch(
        setSession({ user: session.user, accessToken: session.accessToken }),
      );
      pushToast("Account created. Add your first listing.");
      router.push("/dashboard");
    } catch (error) {
      const parsed = parseApiError(error);
      const mapped: Record<string, string> = {};
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        mapped[field] = messages.join(" ");
      }
      setFieldErrors(mapped);
      if (Object.keys(mapped).length === 0) setFormError(parsed.formError);
    }
  }

  return (
    <div className="w-full max-w-md">
      <Eyebrow>ShowNest</Eyebrow>
      <h1 className="mt-3 text-3xl font-bold text-navy dark:text-paper">
        Create your account
      </h1>
      <p className="mt-2 text-sm text-ink/70 dark:text-paper/70">
        Phase 1 gives you listings and the agent dashboard. AI qualification and
        WhatsApp bookings arrive in later phases.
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

      {formError ? (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
        >
          {formError}
        </p>
      ) : null}

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField
          id="signup-name"
          label="Your name"
          type="text"
          autoComplete="name"
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setFieldErrors((prev) => ({ ...prev, name: "" }));
          }}
          error={fieldErrors.name}
        />
        <TextField
          id="signup-email"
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
        <TextField
          id="signup-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: "" }));
          }}
          error={fieldErrors.password}
          hint="At least 8 characters."
        />
        <TextField
          id="signup-agency"
          label="Agency name (optional)"
          type="text"
          autoComplete="organization"
          value={agencyName}
          onChange={(e) => {
            setAgencyName(e.target.value);
            setFieldErrors((prev) => ({ ...prev, agencyName: "" }));
          }}
          error={fieldErrors.agencyName}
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
          {isLoading ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-sm text-ink/70 dark:text-paper/70">
        Already have an account?{" "}
        <Link
          href="/login"
          className="inline-flex min-h-[40px] items-center font-semibold text-navy underline decoration-accent-ink decoration-2 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:text-paper"
        >
          Log in
        </Link>
      </p>
    </div>
  );
}
