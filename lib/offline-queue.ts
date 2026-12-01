import { z } from "zod";
import { localDateFor, type DaySettings } from "./day";

/**
 * Offline write queue (PRD §6 "Offline", FR-MOB-7). Pure logic only: the storage (IndexedDB in the browser,
 * memory in tests) is injected as an `OpStore`, and the network call as `run`.
 *
 * - Logging actions carry an operation id (`OpMeta.id`). A create uses it as the new row's id, so later queued
 *   operations can refer to a row that does not exist on the server yet; the server stores applied ids, so a
 *   replay after a lost response returns the stored result instead of writing twice.
 * - Operations replay strictly in the order they were made (FIFO). A transient failure stops the drain and
 *   retries later with backoff; a permanent one (validation, row gone) drops that operation and moves on.
 * - `at` is the client time the operation was made, so a replay lands on the day it was made, not the day it syncs.
 */

/** Sent with every logging server action. `replay` marks a queued replay: only then are `at` and the id check used. */
export type OpMeta = { id?: string; at?: string; replay?: boolean };

export const opMetaSchema = z
  .object({
    id: z.uuid().optional(),
    at: z.iso.datetime({ offset: true }).optional(),
    replay: z.boolean().optional(),
  })
  .strict();

export type QueuedOp = {
  /** Idempotency key, and the id of the row a create makes. */
  id: string;
  /** FIFO position. */
  seq: number;
  kind: string;
  args: unknown[];
  /** Short human text for toasts ("Task done", "+250 ml water"). */
  label: string;
  /** Whatever the UI needs to show the change as pending (an optimistic row, the page's day id…). */
  hint?: unknown;
  /** Client time the change was made (ISO). */
  at: string;
  attempts: number;
  /** Epoch ms before which the op is not retried. */
  nextAttemptAt: number;
  lastError?: string;
};

export interface OpStore {
  all(): Promise<QueuedOp[]>;
  put(op: QueuedOp): Promise<void>;
  remove(id: string): Promise<void>;
}

/** In-memory store (tests, and browsers without IndexedDB). */
export function createMemoryStore(initial: QueuedOp[] = []): OpStore {
  const ops = new Map(initial.map((o) => [o.id, o]));
  return {
    async all() {
      return [...ops.values()];
    },
    async put(op) {
      ops.set(op.id, { ...op });
    },
    async remove(id) {
      ops.delete(id);
    },
  };
}

/** Oldest first. */
export function inOrder(ops: QueuedOp[]): QueuedOp[] {
  return [...ops].sort((a, b) => a.seq - b.seq || a.at.localeCompare(b.at));
}

export type NewOp = Pick<QueuedOp, "id" | "kind" | "args" | "label" | "at"> & { hint?: unknown };

/** Appends an op at the end of the queue. Re-adding an id that is already queued keeps the original. */
export async function enqueue(store: OpStore, input: NewOp): Promise<QueuedOp> {
  const ops = await store.all();
  const existing = ops.find((o) => o.id === input.id);
  if (existing) return existing;
  const seq = ops.reduce((max, o) => Math.max(max, o.seq), 0) + 1;
  const op: QueuedOp = { ...input, seq, attempts: 0, nextAttemptAt: 0 };
  await store.put(op);
  return op;
}

// ---------------------------------------------------------------------------------------------- outcomes

export type RunOutcome =
  | { status: "ok"; data?: unknown }
  | { status: "rejected"; error: string }
  | { status: "retry"; error: string; network: boolean };

/** Server errors that are not the network give up after this many tries; network errors retry forever. */
export const MAX_SERVER_ATTEMPTS = 6;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

/** 5 s, 10 s, 20 s … capped at 5 minutes. `attempts` counts failures so far (1 = first failure). */
export function backoffMs(attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (attempts - 1));
}

/** A fetch that never reached the server (offline, DNS, dropped connection). */
export function isNetworkError(error: unknown, online = true): boolean {
  if (!online) return true;
  if (error instanceof TypeError) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(message);
}

type ActionResult = { ok: true } | { ok: false; error: string; retryable?: boolean };

/** Maps a server action's result (or what it threw) to what the queue should do with the op. */
export function classify(
  outcome: { result: ActionResult & { data?: unknown } } | { thrown: unknown },
  online = true,
): RunOutcome {
  if ("thrown" in outcome) {
    const error = outcome.thrown instanceof Error ? outcome.thrown.message : "Unknown error";
    return { status: "retry", error, network: isNetworkError(outcome.thrown, online) };
  }
  const r = outcome.result;
  if (r.ok) return { status: "ok", data: r.data };
  if (r.retryable) return { status: "retry", error: r.error, network: false };
  return { status: "rejected", error: r.error };
}

// ---------------------------------------------------------------------------------------------- drain

export type DrainReport = {
  applied: QueuedOp[];
  rejected: { op: QueuedOp; error: string }[];
  /** Ops still queued afterwards. */
  waiting: number;
  /** When the head op may be tried again (epoch ms), if the drain stopped on a retry. */
  retryAt: number | null;
};

/**
 * Replays queued ops oldest first, one at a time. Stops at the first op that must wait (backoff) or fails
 * transiently, so later ops never overtake an earlier one. Permanent failures are dropped and reported.
 */
export async function drain(
  store: OpStore,
  run: (op: QueuedOp) => Promise<RunOutcome>,
  opts: { now?: () => number } = {},
): Promise<DrainReport> {
  const now = opts.now ?? Date.now;
  const report: DrainReport = { applied: [], rejected: [], waiting: 0, retryAt: null };
  const ops = inOrder(await store.all());
  let i = 0;
  for (; i < ops.length; i++) {
    const op = ops[i]!;
    if (op.nextAttemptAt > now()) {
      report.retryAt = op.nextAttemptAt;
      break;
    }
    let outcome: RunOutcome;
    try {
      outcome = await run(op);
    } catch (thrown) {
      outcome = classify({ thrown });
    }
    if (outcome.status === "ok") {
      await store.remove(op.id);
      report.applied.push(op);
      continue;
    }
    if (outcome.status === "rejected") {
      await store.remove(op.id);
      report.rejected.push({ op, error: outcome.error });
      continue;
    }
    const attempts = op.attempts + 1;
    if (!outcome.network && attempts >= MAX_SERVER_ATTEMPTS) {
      await store.remove(op.id);
      report.rejected.push({ op, error: outcome.error });
      continue;
    }
    const nextAttemptAt = now() + backoffMs(attempts);
    await store.put({ ...op, attempts, nextAttemptAt, lastError: outcome.error });
    report.retryAt = nextAttemptAt;
    break;
  }
  report.waiting = ops.length - report.applied.length - report.rejected.length;
  return report;
}

/** Every op waits for the next network change or manual retry, not its backoff (e.g. the device came online). */
export async function resetBackoff(store: OpStore): Promise<void> {
  for (const op of await store.all()) if (op.nextAttemptAt > 0) await store.put({ ...op, nextAttemptAt: 0 });
}

// ---------------------------------------------------------------------------------------------- time and day

/**
 * The instant an op counts as made. Only a replay may move it into the past (the client clock); it is never
 * later than the server's now, and an invalid or missing value means now.
 */
export function resolveOpTime(meta: OpMeta | undefined, now: Date = new Date()): Date {
  if (!meta?.replay || !meta.at) return now;
  const t = new Date(meta.at);
  if (Number.isNaN(t.getTime()) || t > now) return now;
  return t;
}

/** The owner's local date an op was made on, after the day-start rollover. */
export function opDate(op: Pick<QueuedOp, "at">, settings: DaySettings): string {
  return localDateFor(new Date(op.at), settings.timezone, settings.day_start_hour);
}

/** "1 change waiting", "3 changes and 1 photo waiting". */
export function waitingLabel(changes: number, photos: number): string | null {
  const parts: string[] = [];
  if (changes > 0) parts.push(`${changes} change${changes === 1 ? "" : "s"}`);
  if (photos > 0) parts.push(`${photos} photo${photos === 1 ? "" : "s"}`);
  return parts.length ? `${parts.join(" and ")} waiting` : null;
}
