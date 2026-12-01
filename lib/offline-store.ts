"use client";

import { createMemoryStore, inOrder, type OpStore, type QueuedOp } from "./offline-queue";

/**
 * Browser storage for the offline write queue: IndexedDB (`daylog-offline` / `ops`), falling back to memory when
 * IndexedDB is unavailable (some private modes). Every change notifies subscribers in this tab and, through a
 * BroadcastChannel, in other open tabs.
 */
const DB_NAME = "daylog-offline";
const STORE = "ops";
const EVENT = "daylog:ops";

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = createMemoryStore();

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function request<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  if (!db) throw new Error("no-idb");
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let channel: BroadcastChannel | null = null;
function broadcast() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(EVENT));
  try {
    channel ??= new BroadcastChannel(EVENT);
    channel.postMessage("changed");
  } catch {
    // No BroadcastChannel: other tabs catch up on their next sync.
  }
}

/** Ops kept in IndexedDB; a snapshot is cached in memory for synchronous reads by the UI. */
let snapshot: QueuedOp[] = [];
let loaded = false;

async function readAll(): Promise<QueuedOp[]> {
  let stored: QueuedOp[] = [];
  try {
    stored = await request<QueuedOp[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>);
  } catch {
    stored = [];
  }
  const all = new Map(stored.map((o) => [o.id, o]));
  for (const o of await memory.all()) all.set(o.id, o);
  return inOrder([...all.values()]);
}

async function reload() {
  snapshot = await readAll();
  loaded = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(`${EVENT}:snapshot`));
}

export const opStore: OpStore = {
  all: readAll,
  async put(op) {
    try {
      await request("readwrite", (s) => s.put(op));
    } catch {
      await memory.put(op);
    }
    await reload();
    broadcast();
  },
  async remove(id) {
    await memory.remove(id);
    try {
      await request("readwrite", (s) => s.delete(id));
    } catch {
      // Already gone, or no IndexedDB.
    }
    await reload();
    broadcast();
  },
};

let listening = false;
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  void reload();
  try {
    const other = new BroadcastChannel(EVENT);
    other.onmessage = () => void reload();
  } catch {
    // Single tab only.
  }
}

/** Synchronous view of the queue for `useSyncExternalStore`. */
export function subscribeOps(cb: () => void): () => void {
  listen();
  window.addEventListener(`${EVENT}:snapshot`, cb);
  return () => window.removeEventListener(`${EVENT}:snapshot`, cb);
}

const EMPTY: QueuedOp[] = [];
export function getOpsSnapshot(): QueuedOp[] {
  return loaded ? snapshot : EMPTY;
}
export function getServerOpsSnapshot(): QueuedOp[] {
  return EMPTY;
}
