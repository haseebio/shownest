"use client";

import { API_URL } from "@/lib/config";
import { useGetGoogleStatusQuery } from "@/store/api";

/**
 * Google sign-in button driven by the api: enabled -> link into the OAuth
 * flow; disabled -> disabled button showing the api's message. Never a
 * silent failure.
 */
export default function GoogleButton() {
  const { data, isLoading, isError } = useGetGoogleStatusQuery();

  if (isLoading) {
    return (
      <button
        type="button"
        disabled
        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink/60 shadow-card dark:border-deep dark:bg-deep dark:text-paper/60"
      >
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
        Checking Google sign-in…
      </button>
    );
  }

  if (isError || !data) {
    return (
      <div>
        <button
          type="button"
          disabled
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink/60 shadow-card dark:border-deep dark:bg-deep dark:text-paper/60"
        >
          Continue with Google
        </button>
        <p className="mt-2 text-sm text-red-700 dark:text-red-300">
          Could not reach the server to check Google sign-in. Email sign-in
          below still works if the api is up.
        </p>
      </div>
    );
  }

  if (!data.enabled) {
    return (
      <div>
        <button
          type="button"
          disabled
          aria-describedby="google-disabled-message"
          className="flex min-h-[48px] w-full cursor-not-allowed items-center justify-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink/60 shadow-card dark:border-deep dark:bg-deep dark:text-paper/60"
        >
          Continue with Google
        </button>
        <p
          id="google-disabled-message"
          className="mt-2 text-sm text-ink/70 dark:text-paper/70"
        >
          {data.message ?? "Google sign-in is not configured."}
        </p>
      </div>
    );
  }

  return (
    <a
      href={`${API_URL}/auth/google`}
      className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-line bg-white px-4 py-2.5 text-center text-sm font-semibold text-ink shadow-card transition duration-150 hover:border-accent-ink hover:shadow-lift active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-ink dark:border-deep dark:bg-deep dark:text-paper"
    >
      Continue with Google
    </a>
  );
}
