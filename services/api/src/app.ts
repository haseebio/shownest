import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import { graphqlHandler } from "./graphql/server.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { ipLimiter } from "./middleware/rateLimit.js";
import { analyticsRouter } from "./routes/analytics.js";
import { assistantRouter } from "./routes/assistant.js";
import { auditRouter } from "./routes/audit.js";
import { authRouter } from "./routes/auth.js";
import { healthRouter } from "./routes/health.js";
import { importRouter } from "./routes/import.js";
import { internalRouter } from "./routes/internal.js";
import { leadsRouter } from "./routes/leads.js";
import { listingsRouter } from "./routes/listings.js";
import { mediaRouter } from "./routes/media.js";
import { publicRouter } from "./routes/public.js";
import { settingsRouter } from "./routes/settings.js";
import { followUpsRouter, viewingsRouter } from "./routes/viewings.js";
import { webhooksRouter } from "./routes/webhooks.js";

export function createApp() {
  const app = express();
  if (config.TRUST_PROXY > 0) {
    app.set("trust proxy", config.TRUST_PROXY);
  }
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // No Origin header means a non-browser client (curl, server to server).
        cb(null, !origin || config.corsOrigins.includes(origin));
      },
      credentials: true,
    }),
  );
  // Embedding payloads (1536 floats) are ~30kb of JSON, so /internal gets a
  // larger body limit; everything else stays at 10kb. The WhatsApp webhook
  // needs the raw body for HMAC signature verification, so it bypasses the
  // JSON parser entirely.
  const json = express.json({ limit: "10kb" });
  const jsonLarge = express.json({ limit: "256kb" });
  // Legacy import carries a whole CSV (up to 500 rows) in one JSON string.
  const jsonImport = express.json({ limit: "2mb" });
  const rawWebhook = express.raw({ type: "*/*", limit: "256kb" });
  app.use((req, res, next) => {
    if (req.path === "/webhooks/whatsapp" && req.method === "POST") {
      rawWebhook(req, res, next);
    } else if (req.path === "/media/upload" && req.method === "POST") {
      // Multipart: multer parses the body inside the media router.
      next();
    } else if (req.path.startsWith("/import/")) {
      jsonImport(req, res, next);
    } else if (req.path.startsWith("/internal/") || req.path === "/graphql") {
      jsonLarge(req, res, next);
    } else {
      json(req, res, next);
    }
  });
  app.use(cookieParser());

  app.use("/health", healthRouter);
  app.use("/auth", ipLimiter, authRouter);
  app.use("/listings", ipLimiter, listingsRouter);
  app.use("/leads", ipLimiter, leadsRouter);
  app.use("/viewings", ipLimiter, viewingsRouter);
  app.use("/follow-ups", ipLimiter, followUpsRouter);
  app.use("/settings", ipLimiter, settingsRouter);
  // Phase 4: analytics, audit log, media, legacy import, GraphQL.
  app.use("/analytics", ipLimiter, analyticsRouter);
  app.use("/assistant", ipLimiter, assistantRouter);
  app.use("/audit-log", ipLimiter, auditRouter);
  app.use("/media", ipLimiter, mediaRouter);
  app.use("/import", ipLimiter, importRouter);
  app.post("/graphql", ipLimiter, graphqlHandler);
  // Meta webhook: signature-verified (when secret set), no IP ceiling —
  // Meta retries from shared ranges and dedupe makes replays harmless.
  app.use("/webhooks", webhooksRouter);
  // Public buyer chat: own strict limiter inside the router, no auth.
  app.use("/public", publicRouter);
  // Service-to-service: internal key auth inside the router, no IP ceiling
  // (ai-service search/embed calls scale with chat volume).
  app.use("/internal", internalRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
