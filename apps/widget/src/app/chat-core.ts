// Framework-free core of the widget chat: config, session persistence,
// request building and error mapping. The Angular ChatService is a thin
// HttpClient adapter over ChatClient, which keeps this logic unit-testable
// with a mock transport (see tests/chat-core.test.ts).

export interface WidgetConfig {
  apiUrl: string;
  subdomain: string;
  agencyName: string;
}

export interface MatchedListing {
  id: string;
  title: string;
  area: string;
  city: string;
  type: string;
  purpose: string;
  priceAed: number;
  beds: number | null;
  baths: number | null;
  status: string;
}

export interface Viewing {
  id?: string;
  scheduledAt?: string;
  startsAt?: string;
  date?: string;
  time?: string;
  status?: string;
  [key: string]: unknown;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  qualification: unknown;
  matchedListings: MatchedListing[];
  leadId: string | null;
  viewing: Viewing | null;
}

export interface ContactDetails {
  name?: string;
  phone?: string;
  email?: string;
}

export interface ChatPayload extends ContactDetails {
  sessionId?: string;
  message: string;
}

export type ChatTransport = (
  url: string,
  payload: ChatPayload,
) => Promise<ChatResponse>;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class ChatError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ChatError";
    this.status = status;
  }
}

const DEFAULTS: WidgetConfig = {
  apiUrl: "http://localhost:4000",
  subdomain: "demo",
  agencyName: "ShowNest",
};

export function resolveConfig(raw: unknown): WidgetConfig {
  const input =
    raw && typeof raw === "object" ? (raw as Partial<WidgetConfig>) : {};
  const pick = (value: unknown, fallback: string): string =>
    typeof value === "string" && value.trim() ? value.trim() : fallback;
  return {
    apiUrl: pick(input.apiUrl, DEFAULTS.apiUrl).replace(/\/+$/, ""),
    subdomain: pick(input.subdomain, DEFAULTS.subdomain),
    agencyName: pick(input.agencyName, DEFAULTS.agencyName),
  };
}

export function sessionStorageKey(subdomain: string): string {
  return `shownest.widget.session.${subdomain}`;
}

/** Map any transport failure (HttpErrorResponse-shaped or network) to a
 * buyer-friendly ChatError. Never leaks raw server internals. */
export function mapChatError(error: unknown): ChatError {
  if (error instanceof ChatError) return error;
  const status =
    error && typeof error === "object" && "status" in error
      ? Number((error as { status: unknown }).status) || null
      : null;
  if (status === 404) {
    return new ChatError(
      "This agency chat is not available right now. Please try again later.",
      status,
    );
  }
  if (status === 429) {
    return new ChatError(
      "Too many messages just now. Please wait a moment and try again.",
      status,
    );
  }
  if (status !== null && status >= 500) {
    return new ChatError(
      "Something went wrong on our side. Please try again.",
      status,
    );
  }
  return new ChatError(
    "Could not reach the chat service. Check your connection and try again.",
    status,
  );
}

export class ChatClient {
  private sessionId: string | null;
  private readonly config: WidgetConfig;
  private readonly transport: ChatTransport;
  private readonly storage: KeyValueStorage | null;

  constructor(
    config: WidgetConfig,
    transport: ChatTransport,
    storage: KeyValueStorage | null,
  ) {
    this.config = config;
    this.transport = transport;
    this.storage = storage;
    this.sessionId = this.readSession();
  }

  get currentSessionId(): string | null {
    return this.sessionId;
  }

  async send(message: string, contact?: ContactDetails): Promise<ChatResponse> {
    const payload: ChatPayload = { message };
    if (this.sessionId) payload.sessionId = this.sessionId;
    if (contact?.name?.trim()) payload.name = contact.name.trim();
    if (contact?.phone?.trim()) payload.phone = contact.phone.trim();
    if (contact?.email?.trim()) payload.email = contact.email.trim();

    const url = `${this.config.apiUrl}/public/chat/${encodeURIComponent(this.config.subdomain)}`;
    let response: ChatResponse;
    try {
      response = await this.transport(url, payload);
    } catch (error) {
      throw mapChatError(error);
    }
    if (response?.sessionId) {
      this.sessionId = response.sessionId;
      this.writeSession(response.sessionId);
    }
    return {
      sessionId: response?.sessionId ?? this.sessionId ?? "",
      reply: response?.reply ?? "",
      qualification: response?.qualification ?? null,
      matchedListings: Array.isArray(response?.matchedListings)
        ? response.matchedListings
        : [],
      leadId: response?.leadId ?? null,
      viewing: response?.viewing ?? null,
    };
  }

  private readSession(): string | null {
    try {
      return (
        this.storage?.getItem(sessionStorageKey(this.config.subdomain)) ?? null
      );
    } catch {
      return null; // storage can throw in private mode / blocked cookies
    }
  }

  private writeSession(sessionId: string): void {
    try {
      this.storage?.setItem(
        sessionStorageKey(this.config.subdomain),
        sessionId,
      );
    } catch {
      // Session still lives in memory for this page view.
    }
  }
}

export function formatPrice(listing: MatchedListing): string {
  const amount = new Intl.NumberFormat("en-AE").format(listing.priceAed);
  return listing.purpose === "rent" ? `AED ${amount} / year` : `AED ${amount}`;
}

/** Show the inline name+phone capture when the agent reply asks for contact
 * details, or after 3 buyer exchanges — whichever comes first. */
export function shouldAskContact(
  buyerExchanges: number,
  lastReply: string,
  hasContact: boolean,
): boolean {
  if (hasContact) return false;
  if (buyerExchanges >= 3) return true;
  return /\b(name|phone|mobile|whatsapp|contact details|your number)\b/i.test(
    lastReply,
  );
}

export function viewingWhen(viewing: Viewing): string | null {
  const raw = viewing.scheduledAt ?? viewing.startsAt ?? viewing.date;
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const formatted = parsed.toLocaleString("en-AE", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      });
      return viewing.time ? `${formatted} · ${viewing.time}` : formatted;
    }
    return viewing.time ? `${raw} · ${viewing.time}` : raw;
  }
  return viewing.time ?? null;
}
