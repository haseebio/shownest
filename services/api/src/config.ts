import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
  JWT_REFRESH_SECRET: z.string().min(32, "must be at least 32 characters"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  WEB_URL: z.string().url().default("http://localhost:3000"),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: z
    .string()
    .url()
    .default("http://localhost:4000/auth/google/callback"),
  // Number of proxies in front of the api (Render = 1, direct/Docker = 0).
  // Needed so rate limiting sees the real client IP behind a proxy.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // Rate limits per 15-minute window.
  RATE_LIMIT_IP_MAX: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_USER_READ_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_USER_WRITE_MAX: z.coerce.number().int().positive().default(100),
  // Postgres pool size. Lower it behind a connection pooler or on small hosts.
  PG_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Phase 2: ai-service (FastAPI) base URL. Services talk over HTTP only;
  // the ai-service never touches the database.
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  // Shared secret for service-to-service calls (x-internal-key header on
  // /internal/*). The placeholder default keeps local dev working; production
  // refuses it, same as the JWT secrets. Generate with: openssl rand -hex 32
  INTERNAL_API_KEY: z
    .string()
    .min(16, "must be at least 16 characters")
    .default("change-me-internal-key"),
  // Public buyer chat is unauthenticated, so it gets a strict per-IP limit.
  RATE_LIMIT_PUBLIC_CHAT_MAX: z.coerce.number().int().positive().default(30),
  // Phase 3: WhatsApp Cloud API (Meta). All optional: without
  // WHATSAPP_VERIFY_TOKEN the webhook GET verification always fails (403);
  // without WHATSAPP_APP_SECRET inbound signatures are not checked (set it
  // in production); without WHATSAPP_TOKEN replies are stored as queued,
  // never faked as sent.
  WHATSAPP_VERIFY_TOKEN: optionalString,
  WHATSAPP_APP_SECRET: optionalString,
  WHATSAPP_TOKEN: optionalString,
  // Phase 3: MongoDB for activity feed + conversation archive. Optional:
  // unset/down degrades gracefully, core flows never block on Mongo.
  MONGO_URL: optionalString,
  // Phase 3: Redis for BullMQ follow-up jobs. Optional: unset means
  // follow_ups rows wait for the worker's polling backstop.
  REDIS_URL: optionalString,
  // Phase 4: media storage. S3 is used only when bucket, region, and both
  // keys are set; otherwise uploads land on local disk under MEDIA_DIR and
  // are served by GET /media/files/:name.
  AWS_S3_BUCKET: optionalString,
  AWS_REGION: optionalString,
  AWS_ACCESS_KEY_ID: optionalString,
  AWS_SECRET_ACCESS_KEY: optionalString,
  MEDIA_DIR: z.string().trim().min(1).default("./media-data"),
  // Phase 4: legacy MySQL staging for listing imports. Optional: unset
  // stages rows in Postgres (legacy_import_rows) and the import response
  // labels it staging:"postgres-fallback" so nobody mistakes it for MySQL.
  MYSQL_URL: optionalString,
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `  - ${i.path.join(".")}: ${i.message}`,
    );
    console.error(`Invalid environment configuration:\n${lines.join("\n")}`);
    console.error(
      "Copy infra/.env.example to infra/.env and fill in the values.",
    );
    process.exit(1);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    for (const key of [
      "JWT_ACCESS_SECRET",
      "JWT_REFRESH_SECRET",
      "INTERNAL_API_KEY",
    ] as const) {
      if (env[key].startsWith("change-me")) {
        console.error(
          `${key} still has the placeholder value. Set a real secret.`,
        );
        process.exit(1);
      }
    }
  }
  return {
    ...env,
    corsOrigins: env.CORS_ORIGINS.split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  };
}

export const config = load();
