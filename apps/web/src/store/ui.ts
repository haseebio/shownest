import { create } from "zustand";

export interface Toast {
  id: number;
  message: string;
  kind: "success" | "error";
  /** Optional in-app link (realtime notifications: new lead, viewing…). */
  href?: string;
  hrefLabel?: string;
}

export type RealtimeStatus = "connecting" | "live" | "offline";

interface UiState {
  toasts: Toast[];
  mobileMenuOpen: boolean;
  realtimeStatus: RealtimeStatus;
  pushToast: (
    message: string,
    kind?: Toast["kind"],
    link?: { href: string; hrefLabel: string },
  ) => void;
  dismissToast: (id: number) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setRealtimeStatus: (status: RealtimeStatus) => void;
}

let nextToastId = 1;

export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  mobileMenuOpen: false,
  realtimeStatus: "offline",
  pushToast: (message, kind = "success", link) => {
    const id = nextToastId++;
    set({
      toasts: [
        ...get().toasts,
        { id, message, kind, href: link?.href, hrefLabel: link?.hrefLabel },
      ],
    });
    // Linked (realtime) toasts stay a little longer so they can be clicked.
    window.setTimeout(() => get().dismissToast(id), link ? 8000 : 4500);
  },
  dismissToast: (id) =>
    set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),
  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
  setRealtimeStatus: (realtimeStatus) => set({ realtimeStatus }),
}));
