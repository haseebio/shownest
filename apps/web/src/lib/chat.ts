import { API_URL } from "./config";
import type { ApiErrorBody, ChatRequest, ChatResponse } from "./types";

/**
 * Public buyer chat transport. Plain fetch on purpose: no auth header, no
 * refresh-retry loop — the buyer has no account, the agency slug in the URL
 * is the only identifier.
 */
export type ChatResult =
  | { ok: true; data: ChatResponse }
  | { ok: false; status: number | null; code: string | null; message: string };

export async function sendChatMessage(
  subdomain: string,
  payload: ChatRequest,
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetch(
      `${API_URL}/public/chat/${encodeURIComponent(subdomain)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
  } catch {
    return {
      ok: false,
      status: null,
      code: "network",
      message:
        "Your message did not send — the connection dropped. Check your internet, then tap Retry. Your message is kept below.",
    };
  }

  const body = (await res.json().catch(() => null)) as
    | (ChatResponse & Partial<ApiErrorBody>)
    | null;

  if (!res.ok) {
    // Plain-language explanation by failure kind; raw server codes and
    // messages are never shown to the buyer.
    const code = typeof body?.error === "string" ? body.error : null;
    const message =
      res.status === 404 || code === "tenant_not_found"
        ? "This agency chat link is not active. Check the link with the agency."
        : res.status === 429
          ? "The chat is busy right now — too many messages in a short time. Wait a few seconds, then tap Retry."
          : res.status >= 500
            ? "The agency's chat server had a problem and your message did not go through. Tap Retry — your message is kept below."
            : "Your message could not be sent. Tap Retry, or reword it and send again.";
    return { ok: false, status: res.status, code, message };
  }
  if (!body || typeof body.reply !== "string") {
    return {
      ok: false,
      status: res.status,
      code: null,
      message:
        "The chat server sent an unexpected reply. Tap Retry — your message is kept below.",
    };
  }
  return { ok: true, data: body };
}

// The chat session lives in sessionStorage (per tab, per agency) so a page
// refresh mid-conversation continues the same lead instead of starting over.
function sessionKey(subdomain: string) {
  return `shownest.chat.${subdomain}.sessionId`;
}

export function getStoredSessionId(subdomain: string): string | null {
  try {
    return window.sessionStorage.getItem(sessionKey(subdomain));
  } catch {
    return null;
  }
}

export function storeSessionId(subdomain: string, sessionId: string) {
  try {
    window.sessionStorage.setItem(sessionKey(subdomain), sessionId);
  } catch {
    // Private mode / storage disabled: chat still works, just not resumable.
  }
}
