"use client";

import { useEffect } from "react";

const isStatic = (url: string) => url.startsWith(`${location.origin}/_next/static/`);

/**
 * Registers /sw.js in production builds (app shell offline, PRD §7 PWA). The worker is told about every script and
 * style this page loads (including ones loaded before it took control, which it never saw) and about the page
 * itself, so the app hydrates offline next time.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const post = (urls: string[], pages: string[] = []) =>
      navigator.serviceWorker.ready
        .then((registration) => registration.active?.postMessage({ type: "warm", urls, pages }))
        .catch(() => undefined);

    let observer: PerformanceObserver | null = null;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => {
        const loaded = performance.getEntriesByType("resource").map((e) => e.name);
        void post(loaded.filter(isStatic), [location.pathname]);
        if (typeof PerformanceObserver === "undefined") return;
        observer = new PerformanceObserver((list) => {
          const urls = list
            .getEntries()
            .map((e) => e.name)
            .filter(isStatic);
          if (urls.length) void post(urls);
        });
        observer.observe({ type: "resource" });
      })
      .catch(() => {
        // Offline support is a progressive enhancement; the app works without it.
      });
    return () => observer?.disconnect();
  }, []);
  return null;
}
