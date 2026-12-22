"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { clearRefreshToken, setRefreshToken } from "@/lib/auth-storage";
import { fetchMe } from "@/lib/http";
import {
  clearAuth,
  setAccessToken,
  setSession,
  setStatus,
} from "@/store/auth-slice";
import { useAppDispatch } from "@/store";
import { useUiStore } from "@/store/ui";

/**
 * Google OAuth landing: the api redirects here with tokens in the URL
 * fragment (#access_token=...&refresh_token=...). Store them, scrub the
 * fragment from the address bar/history immediately, load the user, and
 * enter the dashboard. Any failure goes back to /login with an error code.
 */
export default function AuthCallbackPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const pushToast = useUiStore((state) => state.pushToast);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function complete() {
      const fragment = new URLSearchParams(
        window.location.hash.replace(/^#/, ""),
      );
      const accessToken = fragment.get("access_token");
      const refreshToken = fragment.get("refresh_token");

      // Scrub tokens from the URL before anything else can read or log it.
      window.history.replaceState(null, "", window.location.pathname);

      if (!accessToken || !refreshToken) {
        router.replace("/login?error=google_failed");
        return;
      }

      // Claim the session synchronously so the app-load restore in
      // Providers does not race this with a second refresh.
      dispatch(setStatus("restoring"));
      dispatch(setAccessToken(accessToken));
      setRefreshToken(refreshToken);

      const user = await fetchMe(accessToken);
      if (!user) {
        clearRefreshToken();
        dispatch(clearAuth());
        router.replace("/login?error=google_failed");
        return;
      }
      dispatch(setSession({ user, accessToken }));
      pushToast(`Welcome, ${user.name}.`);
      router.replace("/dashboard");
    }

    void complete();
  }, [dispatch, pushToast, router]);

  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <p role="status" className="text-ink/70 dark:text-paper/70">
        Signing you in with Google…
      </p>
    </main>
  );
}
