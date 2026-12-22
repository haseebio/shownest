import type { Metadata } from "next";
import type { ReactNode } from "react";
import Providers from "@/components/Providers";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "ShowNest — WhatsApp lead qualification for Dubai agents",
    template: "%s · ShowNest",
  },
  description:
    "ShowNest is being built for Dubai real-estate agents: WhatsApp AI qualification, viewing booking, and a live dashboard. Phase 1 (listings + dashboard) is live now.",
};

// Runs before first paint so there is no flash of the wrong theme.
// Stored choice wins; otherwise the OS preference decides.
const themeScript = `(function(){try{var t=localStorage.getItem("shownest.theme");var dark=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(dark){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
