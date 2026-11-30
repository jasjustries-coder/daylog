import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// The configured Supabase origin (production project, or the local stack for e2e runs) plus hosted wildcards.
function supabaseOrigins(): string {
  const origins = new Set(["https://*.supabase.co", "wss://*.supabase.co"]);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (url) {
    try {
      const { origin, host, protocol } = new URL(url);
      origins.add(origin);
      origins.add(`${protocol === "https:" ? "wss" : "ws"}://${host}`);
    } catch {
      // Ignore a malformed value; the hosted wildcards still apply.
    }
  }
  return [...origins].join(" ");
}
const supabase = supabaseOrigins();
const supabaseHttp = supabase
  .split(" ")
  .filter((o) => o.startsWith("http"))
  .join(" ");

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${supabaseHttp}`,
  "font-src 'self'",
  `connect-src 'self' ${supabase}${isDev ? " ws: http://127.0.0.1:54321" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // e2e runs build into .next-e2e against the local stack, leaving the normal .next build alone.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // The service worker must always be revalidated so updates roll out.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
