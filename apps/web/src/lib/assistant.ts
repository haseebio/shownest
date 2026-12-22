import { fetchWithReauth, type AuthedFetchStore } from "@/store/api";

export interface AssistantResponse {
  intent: string;
  reply: string;
}

/** Ask the agent assistant; answers come from your own agency data only. */
export async function askAssistant(
  store: AuthedFetchStore,
  message: string,
): Promise<AssistantResponse> {
  const res = await fetchWithReauth(store, "/assistant/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON body: generic message below.
  }
  if (!res.ok) {
    // Plain-language explanation; raw codes/status stay out of the UI.
    const msg =
      res.status === 401 || res.status === 403
        ? "Your session expired. Log in again, then ask once more."
        : res.status === 429
          ? "Too many questions in a short time. Wait a few seconds, then retry."
          : res.status >= 500
            ? "The server had a problem answering. Tap Retry below."
            : "That question could not be sent. Tap Retry below.";
    throw new Error(msg);
  }
  return data as AssistantResponse;
}
