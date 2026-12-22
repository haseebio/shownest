const isDev = process.env.NODE_ENV === "development";

// The api lives on its own origin (Render in production, localhost in dev).
// connect-src must allow exactly that origin and nothing else third-party.
function apiOrigin() {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000")
      .origin;
  } catch {
    return "http://localhost:4000";
  }
}

// Socket.io realtime (Phase 3) upgrades to a websocket on the same api
// origin; connect-src needs the ws(s) form of that origin too.
function apiSocketOrigin() {
  const origin = apiOrigin();
  if (origin.startsWith("https://")) return `wss://${origin.slice(8)}`;
  if (origin.startsWith("http://")) return `ws://${origin.slice(7)}`;
  return origin;
}

function contentSecurityPolicy() {
  const directives = [
    "default-src 'self'",
    // Next.js emits inline bootstrap/RSC scripts; no third-party script
    // origins are allowed. Dev additionally needs eval + websockets for HMR.
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Listing photos are agent-supplied https URLs; uploaded photos (Phase 4)
    // may be served from the api origin itself.
    `img-src 'self' data: https: ${apiOrigin()}`,
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin()} ${apiSocketOrigin()}${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Pin tracing root to this app: Next 15.5 otherwise infers the monorepo
  // root from a parent lockfile and nests standalone output under
  // apps/web/, breaking `node server.js` (Docker CMD + harness).
  outputFileTracingRoot: import.meta.dirname,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
