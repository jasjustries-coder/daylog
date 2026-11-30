/* Daylog service worker (PRD §7 PWA). Hand-written, no dependencies.
 * - Navigations: network first; offline → last good copy of that page → /offline.
 * - Static assets (/_next/static, icons): cache first.
 * - Never cached: auth routes, /api/*, server actions (POST), RSC payloads, anything cross-origin (Supabase).
 */
const VERSION = "v1";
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

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    const landedOnLogin = new URL(response.url || request.url).pathname === "/login";
    if (landedOnLogin) {
      // Signed out: drop every cached page so no data outlives the session.
      await caches.delete(PAGE_CACHE);
    } else if (response.ok && response.type === "basic" && !response.redirected) {
      await cache.put(request, response.clone());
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
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (isNeverCached(url, request)) return;
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
});
