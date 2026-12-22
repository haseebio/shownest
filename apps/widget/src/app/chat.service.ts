import { HttpClient } from "@angular/common/http";
import { inject, Injectable, InjectionToken } from "@angular/core";
import { firstValueFrom } from "rxjs";
import {
  ChatClient,
  type ChatResponse,
  type ContactDetails,
  type WidgetConfig,
} from "./chat-core";

export const WIDGET_CONFIG = new InjectionToken<WidgetConfig>("WIDGET_CONFIG");

/** Thin HttpClient adapter over the framework-free ChatClient. */
@Injectable({ providedIn: "root" })
export class ChatService {
  private readonly http = inject(HttpClient);
  readonly config = inject(WIDGET_CONFIG);
  private readonly client = new ChatClient(
    this.config,
    (url, payload) =>
      firstValueFrom(this.http.post<ChatResponse>(url, payload)),
    typeof sessionStorage !== "undefined" ? sessionStorage : null,
  );

  send(message: string, contact?: ContactDetails): Promise<ChatResponse> {
    return this.client.send(message, contact);
  }
}
