/* Daylog service worker (PRD §7 PWA). Hand-written, no dependencies.
 * - Navigations: network first; offline → last good copy of that page → /offline.
 * - Static assets (/_next/static, icons): cache first.
 * - Never cached: auth routes, /api/*, server actions (POST), RSC payloads, anything cross-origin (Supabase).
 * - "warm" message from the page: caches the scripts and styles it loaded before this worker controlled it, and
 *   the page itself, so Today opens offline after the first visit. Logging offline then works from that cached
 *   page through the app's IndexedDB write queue (FR-MOB-7).
 */
const VERSION = "v2";
const STATIC_CACHE = `daylog-static-${VERSION}`;
const PAGE_CACHE = `daylog-pages-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/manifest.webmanifest", "/icons/192"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("daylog-") && k !== STATIC_CACHE && k !== PAGE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isNeverCached(url, request) {
  if (url.origin !== self.location.origin) return true;
  if (request.method !== "GET") return true;
  if (url.pathname.startsWith("/auth/") || url.pathname === "/login" || url.pathname.startsWith("/api/")) return true;
  if (request.headers.get("RSC") || request.headers.has("Next-Router-State-Tree") || url.searchParams.has("_rsc"))
    return true;
  return false;
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/icon" ||
    url.pathname === "/apple-icon" ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico"
  );
}

/** Caches every /_next/static file a page references (scripts, styles, lazy chunks), so it can hydrate offline. */
async function cacheAssetsOf(response) {
  const html = await response.text();
  const urls = [...new Set(html.match(/\/_next\/static\/[^"'\s\\)]+/g) ?? [])].slice(0, 300);
  const statics = await caches.open(STATIC_CACHE);
  await Promise.all(
    urls.map(async (path) => {
      try {
        const href = new URL(path, self.location.origin).href;
        if (await statics.match(href)) return;
        const asset = await fetch(href);
        if (asset.ok && asset.type === "basic") await statics.put(href, asset);
      } catch {
        // Best effort: it is cached on its next use.
      }
    }),
  );
}

async function networkFirstPage(request, waitUntil) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    const landedOnLogin = new URL(response.url || request.url).pathname === "/login";
    if (landedOnLogin) {
      // Signed out: drop every cached page so no data outlives the session.
      await caches.delete(PAGE_CACHE);
    } else if (response.ok && response.type === "basic" && !response.redirected) {
      const copy = response.clone();
      await cache.put(request, response.clone());
      const assets = cacheAssetsOf(copy);
      if (waitUntil) waitUntil(assets);
      else await assets;
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    return offline ?? new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function warm(urls, pages) {
  const statics = await caches.open(STATIC_CACHE);
  await Promise.all(
    urls.map(async (u) => {
      try {
        const url = new URL(u, self.location.origin);
        if (url.origin !== self.location.origin || !isStaticAsset(url)) return;
        if (await statics.match(url.href)) return;
        const response = await fetch(url.href);
        if (response.ok && response.type === "basic") await statics.put(url.href, response);
      } catch {
        // Best effort.
      }
    }),
  );
  for (const p of pages) {
    try {
      const url = new URL(p, self.location.origin);
      if (url.origin !== self.location.origin || url.pathname === "/login") continue;
      if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/api/")) continue;
      // Already cached: later navigations through this worker keep it fresh.
      if (await (await caches.open(PAGE_CACHE)).match(url.href, { ignoreSearch: true })) continue;
      await networkFirstPage(new Request(url.href, { credentials: "same-origin" }));
    } catch {
      // Offline or failed: the next visit caches it.
    }
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "warm") return;
  const urls = Array.isArray(data.urls) ? data.urls.filter((u) => typeof u === "string").slice(0, 300) : [];
  const pages = Array.isArray(data.pages) ? data.pages.filter((u) => typeof u === "string").slice(0, 5) : [];
  event.waitUntil(warm(urls, pages));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    if (url.origin !== self.location.origin) return;
    if (url.pathname === "/login" || url.pathname.startsWith("/auth/")) {
      event.waitUntil(caches.delete(PAGE_CACHE));
      return;
    }
    if (url.pathname.startsWith("/api/")) return;
    event.respondWith(networkFirstPage(request, (p) => event.waitUntil(p)));
    return;
  }

  if (isNeverCached(url, request)) return;
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
});
