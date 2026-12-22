import { Component, inject, signal } from "@angular/core";
import {
  formatPrice,
  shouldAskContact,
  viewingWhen,
  type ContactDetails,
  type MatchedListing,
  type Viewing,
} from "./chat-core";
import { ChatService } from "./chat.service";

interface ChatMessage {
  from: "buyer" | "agent";
  text: string;
  listings?: MatchedListing[];
  viewing?: Viewing | null;
}

@Component({
  selector: "sn-widget",
  standalone: true,
  templateUrl: "./widget.component.html",
  styleUrl: "./widget.component.css",
})
export class WidgetComponent {
  private readonly chat = inject(ChatService);
  readonly agencyName = this.chat.config.agencyName;

  readonly open = signal(false);
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);
  readonly messages = signal<ChatMessage[]>([
    {
      from: "agent",
      text: "Hi! Tell me what you're looking for — area, budget, buy or rent — and I'll match listings and can book a viewing.",
    },
  ]);
  readonly askContact = signal(false);

  readonly draft = signal("");
  readonly contactName = signal("");
  readonly contactPhone = signal("");

  private buyerExchanges = 0;
  private contact: ContactDetails | null = null;
  private lastFailed: { message: string; contact?: ContactDetails } | null =
    null;

  toggle(): void {
    this.open.update((value) => !value);
  }

  async send(event?: Event): Promise<void> {
    event?.preventDefault();
    const message = this.draft().trim();
    if (!message || this.sending()) return;
    this.draft.set("");
    await this.deliver(message, this.contact ?? undefined, true);
  }

  async submitContact(event?: Event): Promise<void> {
    event?.preventDefault();
    const name = this.contactName().trim();
    const phone = this.contactPhone().trim();
    if (!name || !phone || this.sending()) return;
    this.contact = { name, phone };
    this.askContact.set(false);
    await this.deliver(
      `My name is ${name} and my phone number is ${phone}.`,
      this.contact,
      true,
    );
  }

  async retry(): Promise<void> {
    if (!this.lastFailed || this.sending()) return;
    const { message, contact } = this.lastFailed;
    await this.deliver(message, contact, false);
  }

  price(listing: MatchedListing): string {
    return formatPrice(listing);
  }

  when(viewing: Viewing): string | null {
    return viewingWhen(viewing);
  }

  private async deliver(
    message: string,
    contact: ContactDetails | undefined,
    showBuyerMessage: boolean,
  ): Promise<void> {
    if (showBuyerMessage) {
      this.messages.update((list) => [
        ...list,
        { from: "buyer", text: message },
      ]);
      this.buyerExchanges += 1;
    }
    this.sending.set(true);
    this.error.set(null);
    try {
      const response = await this.chat.send(message, contact);
      this.lastFailed = null;
      this.messages.update((list) => [
        ...list,
        {
          from: "agent",
          text: response.reply,
          listings: response.matchedListings,
          viewing: response.viewing,
        },
      ]);
      this.askContact.set(
        shouldAskContact(
          this.buyerExchanges,
          response.reply,
          this.contact !== null,
        ),
      );
    } catch (error) {
      this.lastFailed = { message, contact };
      this.error.set(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      this.sending.set(false);
    }
  }
}
