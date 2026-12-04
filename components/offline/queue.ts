"use client";

import { toast } from "sonner";
import {
  classify,
  drain,
  enqueue,
  isNetworkError,
  resetBackoff,
  type OpMeta,
  type QueuedOp,
  type RunOutcome,
} from "@/lib/offline-queue";
import { opStore } from "@/lib/offline-store";
import { processQueue as processPhotoQueue } from "@/lib/photos/queue";
import type { Result } from "@/lib/services/result";

/**
 * Client side of the offline write queue (FR-MOB-7). Logging actions run through `queueable`: online they call
 * the server action directly (with an op id, so a lost response can be replayed safely); offline, or when the
 * request never reaches the server, or while older changes still wait, they are queued in IndexedDB and replayed
 * in order through the same server action. Every other action goes through `onlineOnly`, which answers with a
 * clear "You're offline" error instead of throwing.
 */

/** What a queued call returns: saved locally, will sync. `opId` is also the id of a row it creates. */
export type Queued = { ok: true; queued: true; opId: string; data?: undefined };
/** A logging call: the server answer (`queued` unset) or saved on this device to sync later. */
export type Logged<T> = (Result<T> & { queued?: false }) | Queued;

type Runner = (meta: OpMeta, ...args: never[]) => Promise<Result<unknown>>;
const runners = new Map<string, Runner>();
/** The "you're offline" notice shows once per offline spell. */
let toldOffline = false;

export const OFFLINE_MESSAGE = "You're offline. This change needs a connection.";
type Offline = { ok: false; error: string; fieldErrors?: Record<string, string> };
const offline = (): Offline => ({ ok: false, error: OFFLINE_MESSAGE });

function online(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/**
 * A logging action that works offline. `call` passes the op meta to the server action; `label` names the change
 * for the "could not save" toast.
 */
export function queueable<A extends unknown[], T>(
  kind: string,
  call: (meta: OpMeta, ...args: A) => Promise<Result<T>>,
  label: (args: NoInfer<A>) => string,
): (...args: A) => Promise<Logged<T>> {
  runners.set(kind, call as unknown as Runner);
  return async (...args: A) => {
    const id = crypto.randomUUID();
    const at = new Date().toISOString();
    const queue = async (): Promise<Queued> => {
      await enqueue(opStore, { id, kind, args: args as unknown[], label: label(args), at });
      if (!online() && !toldOffline) {
        toldOffline = true;
        toast("You're offline", { description: "Changes are saved on this device and sync when you're back." });
      }
      scheduleSync(0);
      return { ok: true, queued: true, opId: id };
    };
    // Keep order: while anything is queued, later changes queue behind it.
    if (!online() || (await opStore.all()).length > 0) return queue();
    try {
      return await call({ id }, ...args);
    } catch (error) {
      if (isNetworkError(error, online())) return queue();
      throw error;
    }
  };
}

/** Settings, libraries, planning and deletes: refused with a clear message while offline (never queued). */
export function onlineOnly<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R | Offline> {
  return async (...args: A) => {
    if (!online()) return offline();
    try {
      return await fn(...args);
    } catch (error) {
      if (isNetworkError(error, online())) return offline();
      throw error;
    }
  };
}

// ---------------------------------------------------------------------------------------------- sync

async function replay(op: QueuedOp): Promise<RunOutcome> {
  const runner = runners.get(op.kind);
  if (!runner) return { status: "rejected", error: "This change is no longer supported." };
  try {
    const result = await runner({ id: op.id, at: op.at, replay: true }, ...(op.args as never[]));
    return classify({ result }, online());
  } catch (thrown) {
    return classify({ thrown }, online());
  }
}

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let onApplied: (() => void) | null = null;

/** Called after a sync applied changes (the app layout refreshes the page data). */
export function setOnApplied(cb: (() => void) | null) {
  onApplied = cb;
}

function scheduleSync(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(
    () => {
      timer = null;
      void syncNow();
    },
    Math.max(0, ms),
  );
}

async function withLock(fn: () => Promise<void>) {
  // One tab replays at a time, so two tabs never send the same op together.
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks?.request) await locks.request("daylog-offline-sync", { ifAvailable: true }, async (lock) => lock && fn());
  else await fn();
}

/** Replays queued changes now (if online), then uploads waiting photos. Safe to call often. */
export async function syncNow(opts: { resetBackoff?: boolean } = {}): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  if (!online()) return;
  toldOffline = false;
  running = true;
  try {
    if (opts.resetBackoff) await resetBackoff(opStore);
    do {
      again = false;
      await withLock(async () => {
        const report = await drain(opStore, replay);
        if (report.rejected.length > 0) {
          const names = report.rejected.map((r) => `${r.op.label}: ${r.error}`);
          toast.error(
            report.rejected.length === 1
              ? "1 offline change could not be saved"
              : `${report.rejected.length} offline changes could not be saved`,
            { description: names.join(" · "), duration: 10_000 },
          );
        }
        if (report.applied.length > 0 || report.rejected.length > 0) onApplied?.();
        if (report.retryAt) scheduleSync(report.retryAt - Date.now());
      });
    } while (again);
  } finally {
    running = false;
  }
  await processPhotoQueue();
}
