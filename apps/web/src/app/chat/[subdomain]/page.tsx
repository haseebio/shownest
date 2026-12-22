import type { Metadata } from "next";
import BuyerChat from "@/components/BuyerChat";

export const metadata: Metadata = {
  title: "Property chat",
  description:
    "Chat with the agency assistant to find matching listings and book a viewing.",
  robots: { index: false, follow: false },
};

export default async function ChatPage({
  params,
}: {
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain } = await params;
  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-gradient-to-br from-navy via-harbor to-abyss">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgb(11_107_111/0.35),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgb(185_138_47/0.14),transparent_50%)]"
      />
      <div className="relative mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col sm:px-6 sm:py-8">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t-2 border-brass/70 bg-paper shadow-panel dark:bg-abyss sm:rounded-[2rem] sm:border sm:border-line/20 sm:border-t-2 sm:border-t-brass/70">
          <BuyerChat subdomain={subdomain} />
        </div>
      </div>
    </div>
  );
}
