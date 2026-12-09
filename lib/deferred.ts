"use client";

import { lazy } from "@/lib/lazy";

/**
 * Code that Today and the other app screens need only after a tap, loaded on demand instead of with the page:
 * the sheet (dialog) code, the browser Supabase client (photo uploads, the offline session read) and the zod
 * schemas the forms check before saving. `preloadDeferred` fetches them once the page has loaded and gone idle, so a tap never waits
 * and they are in the service worker's cache before the app goes offline.
 */
export const loadSupabaseClient = lazy(() => import("@/lib/supabase/client"));
export const loadDailySchemas = lazy(() => import("@/lib/schemas/daily"));
export const loadDayEntrySchemas = lazy(() => import("@/lib/schemas/day-entry"));
export const loadSpendSchemas = lazy(() => import("@/lib/schemas/spend"));

/** The sheet (dialog) implementation behind components/ui/sheet.tsx; `sheetImpl()` is it once loaded. */
export type SheetImpl = typeof import("@/components/ui/sheet-impl");
let sheetModule: SheetImpl | null = null;
export const loadSheetImpl = lazy(() =>
  import("@/components/ui/sheet-impl").then((m) => {
    sheetModule = m;
    return m;
  }),
);
export function sheetImpl(): SheetImpl | null {
  return sheetModule;
}

export const DEFERRED_DELAY_MS = 2000;

const ALL = [loadSheetImpl, loadSupabaseClient, loadDailySchemas, loadDayEntrySchemas, loadSpendSchemas];

/**
 * Runs `fn` `delayMs` after the load event, when the browser is idle. Streamed sections (Today's header, a meal's
 * items) often paint after the load event, so the delay keeps background fetches clear of the largest paint.
 */
export function afterLoadIdle(fn: () => void, delayMs = DEFERRED_DELAY_MS): () => void {
  let cancel = () => {};
  const idle = () => {
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(fn, { timeout: 5000 });
        cancel = () => window.cancelIdleCallback(id);
      } else fn();
    }, delayMs);
    cancel = () => window.clearTimeout(timer);
  };
  if (document.readyState === "complete") {
    idle();
    return () => cancel();
  }
  window.addEventListener("load", idle, { once: true });
  return () => {
    window.removeEventListener("load", idle);
    cancel();
  };
}

export function preloadDeferred(): () => void {
  return afterLoadIdle(() => {
    for (const load of ALL) void load().catch(() => undefined);
  });
}
