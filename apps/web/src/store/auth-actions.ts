import { clearRefreshToken, getRefreshToken } from "@/lib/auth-storage";
import { API_URL } from "@/lib/config";
import { api } from "./api";
import { clearAuth } from "./auth-slice";
import type { AppDispatch } from "./index";

/**
 * Logout = server revocation + clear storage + clear Redux + reset RTK
 * cache. Never client-only: the next user on this browser must not see the
 * previous agent's cached listings, and the refresh token must die
 * server-side even if it was copied.
 */
export async function logout(dispatch: AppDispatch): Promise<void> {
  const refreshToken = getRefreshToken();
  if (refreshToken) {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // Network failure: still clear locally. The token expires server-side.
    }
  }
  clearRefreshToken();
  dispatch(clearAuth());
  dispatch(api.util.resetApiState());
}
