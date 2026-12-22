"use client";

import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL } from "@/lib/config";
import { useAppDispatch, useAppSelector } from "@/store";
import { api } from "@/store/api";
import { useUiStore } from "@/store/ui";

interface RealtimePayload {
  id?: string;
  leadId?: string;
  [key: string]: unknown;
}

/**
 * Live dashboard updates over Socket.io (Phase 3).
 *
 * Connects to the api origin with the in-memory access token as handshake
 * auth. The effect re-runs when the token changes (silent refresh), so the
 * socket always carries a fresh token; it disconnects on logout/unmount.
 * Events only invalidate RTK Query tags (the api stays the source of truth)
 * plus a toast for the two events an agent must not miss.
 *
 * Failure is graceful: if the socket cannot connect, the status dot shows
 * offline and RTK Query refetch-on-focus keeps leads/viewings fresh.
 */
export function useRealtime() {
  const dispatch = useAppDispatch();
  const accessToken = useAppSelector((state) => state.auth.accessToken);
  const status = useAppSelector((state) => state.auth.status);
  const pushToast = useUiStore((state) => state.pushToast);
  const setRealtimeStatus = useUiStore((state) => state.setRealtimeStatus);

  useEffect(() => {
    if (status !== "authenticated" || !accessToken) {
      setRealtimeStatus("offline");
      return;
    }

    setRealtimeStatus("connecting");
    const socket: Socket = io(API_URL, {
      auth: { token: accessToken },
      // Polling first, upgrade to websocket — works behind strict proxies.
      transports: ["polling", "websocket"],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      timeout: 10000,
    });

    socket.on("connect", () => setRealtimeStatus("live"));
    socket.on("disconnect", () => setRealtimeStatus("offline"));
    socket.on("connect_error", () => setRealtimeStatus("offline"));

    socket.on("lead.created", (payload: RealtimePayload) => {
      dispatch(api.util.invalidateTags(["Lead"]));
      pushToast("New lead arrived.", "success", {
        href: payload?.id
          ? `/dashboard/leads/${payload.id}`
          : "/dashboard/leads",
        hrefLabel: "View lead",
      });
    });
    socket.on("lead.updated", () => {
      dispatch(api.util.invalidateTags(["Lead"]));
    });
    socket.on("viewing.created", () => {
      dispatch(api.util.invalidateTags(["Viewing", "Lead"]));
      pushToast("Viewing booked.", "success", {
        href: "/dashboard/viewings",
        hrefLabel: "View viewings",
      });
    });
    socket.on("viewing.updated", () => {
      dispatch(api.util.invalidateTags(["Viewing"]));
    });
    socket.on("message.received", () => {
      dispatch(api.util.invalidateTags(["Lead"]));
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      setRealtimeStatus("offline");
    };
  }, [accessToken, status, dispatch, pushToast, setRealtimeStatus]);
}
