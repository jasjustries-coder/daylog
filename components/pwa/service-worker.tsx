"use client";

import { useEffect } from "react";

/** Registers /sw.js in production builds (app shell offline, PRD §7 PWA). */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Offline support is a progressive enhancement; the app works without it.
    });
  }, []);
  return null;
}
