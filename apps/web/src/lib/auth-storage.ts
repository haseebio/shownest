// Token model (Haseeb's decision, Dec 8): the short-lived access token lives
// in Redux memory only; the refresh token lives in localStorage. Refresh
// tokens are single-use with rotation + reuse detection on the api, and the
// app ships a strict CSP with zero third-party JS to bound the XSS risk.
const REFRESH_KEY = "shownest.refreshToken";

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

export function setRefreshToken(token: string) {
  try {
    window.localStorage.setItem(REFRESH_KEY, token);
  } catch {
    // Storage unavailable (private mode): session lasts until reload.
  }
}

export function clearRefreshToken() {
  try {
    window.localStorage.removeItem(REFRESH_KEY);
  } catch {
    // Nothing to clear.
  }
}
