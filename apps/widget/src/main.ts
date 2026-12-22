import { provideHttpClient, withFetch } from "@angular/common/http";
import { createApplication } from "@angular/platform-browser";
import { createCustomElement } from "@angular/elements";
import { resolveConfig } from "./app/chat-core";
import { WIDGET_CONFIG } from "./app/chat.service";
import { WidgetComponent } from "./app/widget.component";

declare global {
  interface Window {
    ShownestWidget?: {
      apiUrl?: string;
      subdomain?: string;
      agencyName?: string;
    };
  }
}

async function bootstrap(): Promise<void> {
  const config = resolveConfig(window.ShownestWidget);
  const app = await createApplication({
    providers: [
      // Zoneless change detection is the Angular default (v21+); no zone.js.
      provideHttpClient(withFetch()),
      { provide: WIDGET_CONFIG, useValue: config },
    ],
  });
  if (!customElements.get("shownest-widget")) {
    customElements.define(
      "shownest-widget",
      createCustomElement(WidgetComponent, { injector: app.injector }),
    );
  }
}

void bootstrap();
