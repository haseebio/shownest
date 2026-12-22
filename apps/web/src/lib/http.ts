import { API_URL } from "./config";
import type { ApiErrorBody, User } from "./types";

/** Fetch the current user with a raw access token (session restore path). */
export async function fetchMe(accessToken: string): Promise<User | null> {
  try {
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user: User };
    return data.user;
  } catch {
    return null;
  }
}

export interface ParsedApiError {
  status: number | null;
  code: string | null;
  message: string;
  fieldErrors: Record<string, string[]>;
  formError: string | null;
}

const NETWORK_MESSAGE =
  "Could not reach the server. Check your connection and try again.";

/**
 * Turn an RTK Query error (or anything else) into displayable pieces:
 * per-field errors from `details`, plus one form-level message.
 */
export function parseApiError(error: unknown): ParsedApiError {
  const fallback: ParsedApiError = {
    status: null,
    code: null,
    message: NETWORK_MESSAGE,
    fieldErrors: {},
    formError: NETWORK_MESSAGE,
  };
  if (!error || typeof error !== "object") return fallback;

  const err = error as { status?: unknown; data?: unknown };
  if (typeof err.status !== "number") return fallback; // FETCH_ERROR etc.

  const body = (err.data ?? {}) as Partial<ApiErrorBody>;
  const details = body.details ?? {};
  const fieldErrors: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(details)) {
    if (field !== "_form" && Array.isArray(messages)) {
      fieldErrors[field] = messages;
    }
  }
  const formMessages = details._form;
  const message =
    typeof body.message === "string" && body.message
      ? body.message
      : "Something went wrong. Please try again.";

  return {
    status: err.status,
    code: typeof body.error === "string" ? body.error : null,
    message,
    fieldErrors,
    formError:
      Array.isArray(formMessages) && formMessages.length > 0
        ? formMessages.join(" ")
        : message,
  };
}
