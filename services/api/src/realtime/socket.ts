import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { Redis } from "ioredis";
import { Server } from "socket.io";
import { verifyAccessToken } from "../auth/tokens.js";
import { config } from "../config.js";

// Realtime dashboard updates. Clients connect with the same access JWT the
// REST api uses (handshake auth: { token }) and join their tenant room, so
// an agent only ever receives their own agency's events.
// Phase 4: when REDIS_URL is set, the Socket.io Redis adapter fans events
// out across api instances. Fail-open: any Redis problem logs and keeps the
// in-memory adapter; boot never blocks on Redis.
let io: Server | null = null;

function attachRedisAdapter(server: Server): void {
  if (!config.REDIS_URL) return;
  try {
    const options = {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => Math.min(times * 1000, 30_000),
    };
    const pubClient = new Redis(config.REDIS_URL, options);
    const subClient = pubClient.duplicate();
    let warned = false;
    const onError = (err: Error) => {
      if (!warned) {
        console.error(
          "Redis (socket adapter) error, realtime stays per-instance:",
          err.message,
        );
        warned = true;
      }
    };
    pubClient.on("error", onError);
    subClient.on("error", onError);
    // Attach only once BOTH clients are ready: with the offline queue off,
    // the adapter's psubscribe on a not-yet-ready sub client rejects and
    // crashes the process as an unhandled rejection (found on a real
    // Docker boot, Dec 13). Until both are ready (or if Redis never comes
    // up), realtime stays on the in-memory adapter.
    let attached = false;
    const attach = () => {
      if (attached) return;
      if (pubClient.status !== "ready" || subClient.status !== "ready") {
        return;
      }
      attached = true;
      try {
        server.adapter(createAdapter(pubClient, subClient));
        console.log("Socket.io Redis adapter enabled");
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    };
    pubClient.on("ready", attach);
    subClient.on("ready", attach);
    attach();
  } catch (err) {
    console.error(
      "Socket.io Redis adapter failed to start, using in-memory adapter:",
      err instanceof Error ? err.message : err,
    );
  }
}

export function initRealtime(server: HttpServer): Server {
  io = new Server(server, {
    cors: {
      origin: (origin, cb) => {
        cb(null, !origin || config.corsOrigins.includes(origin));
      },
      credentials: true,
    },
  });
  attachRedisAdapter(io);

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as unknown;
    if (typeof token !== "string" || token === "") {
      next(new Error("unauthorized"));
      return;
    }
    try {
      const claims = verifyAccessToken(token);
      socket.data.tenantId = claims.tenantId;
      socket.data.userId = claims.sub;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    void socket.join(`tenant:${socket.data.tenantId as string}`);
  });

  return io;
}

// Fire-and-forget: realtime must never fail a request that already saved.
export function emitToTenant(
  tenantId: string,
  event: string,
  payload: Record<string, unknown>,
): void {
  try {
    io?.to(`tenant:${tenantId}`).emit(event, payload);
  } catch (err) {
    console.error("Realtime emit failed:", err);
  }
}
