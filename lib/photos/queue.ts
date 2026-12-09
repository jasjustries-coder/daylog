"use client";

import { loadSupabaseClient } from "@/lib/deferred";
import type { Result } from "@/lib/services/result";
import { compressPhoto } from "./compress";
import { PHOTO_BUCKET, photoPaths, type PhotoMime } from "./paths";

/**
 * Photo upload queue (FR-FOOD-4, FR-MOB-7). Every captured photo is compressed and stored in IndexedDB first,
 * then uploaded; the record is removed only after the file and its `photos` row exist. Uploads retry on the
 * `online` event, on app load and on a timer, so a dropped network or a closed app loses nothing.
 */
export type QueuedPhoto = {
  id: string;
  userId: string;
  entityType: "meal" | "day";
  entityId: string;
  mime: PhotoMime;
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
  takenAt: string;
  attempts: number;
};

export type RecordPhoto = (input: {
  id: string;
  entity_type: "meal" | "day";
  entity_id: string;
  storage_path: string;
  thumb_path: string;
  width: number;
  height: number;
  bytes: number;
  taken_at: string;
}) => Promise<Result<unknown>>;

const DB_NAME = "daylog-photos";
const STORE = "queue";
const EVENT = "daylog:photo-queue";
const RETRY_MS = 30_000;

// ------------------------------------------------------------------------------------ tiny IndexedDB wrapper

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** Used only when IndexedDB is unavailable (some private modes): uploads still work while the page lives. */
const memory = new Map<string, QueuedPhoto>();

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

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        if (!db) return reject(new Error("no-idb"));
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function put(record: QueuedPhoto): Promise<void> {
  try {
    await tx("readwrite", (s) => s.put(record));
  } catch {
    memory.set(record.id, record);
  }
}

async function remove(id: string): Promise<void> {
  memory.delete(id);
  try {
    await tx("readwrite", (s) => s.delete(id));
  } catch {
    // Already gone, or no IndexedDB.
  }
}

/** Everything still waiting to upload, oldest first. */
export async function listQueued(): Promise<QueuedPhoto[]> {
  let stored: QueuedPhoto[] = [];
  try {
    stored = await tx<QueuedPhoto[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedPhoto[]>);
  } catch {
    stored = [];
  }
  const all = new Map(stored.map((r) => [r.id, r]));
  for (const [id, r] of memory) all.set(id, r);
  return [...all.values()].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
}

// ------------------------------------------------------------------------------------ change notifications

function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

export function subscribeQueue(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

// ------------------------------------------------------------------------------------ enqueue + upload

let recorder: RecordPhoto | null = null;
let running = false;
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

/** Compresses a captured photo and queues it for upload to an entity (a meal, or a day for its photo of the day). */
export async function queuePhoto(
  file: Blob,
  target: { userId: string; entityType: "meal" | "day"; entityId: string },
): Promise<void> {
  const compressed = await compressPhoto(file);
  const lastModified = "lastModified" in file ? (file as File).lastModified : Date.now();
  await put({
    id: crypto.randomUUID(),
    ...target,
    mime: compressed.mime,
    full: compressed.full,
    thumb: compressed.thumb,
    width: compressed.width,
    height: compressed.height,
    takenAt: new Date(lastModified || Date.now()).toISOString(),
    attempts: 0,
  });
  notify();
  void processQueue();
}

async function uploadOne(record: QueuedPhoto, record_: RecordPhoto): Promise<void> {
  const { createClient } = await loadSupabaseClient();
  const supabase = createClient();
  const { storagePath, thumbPath } = photoPaths({
    userId: record.userId,
    id: record.id,
    takenAt: new Date(record.takenAt),
    mime: record.mime,
  });
  const bucket = supabase.storage.from(PHOTO_BUCKET);
  for (const [path, blob] of [
    [storagePath, record.full],
    [thumbPath, record.thumb],
  ] as const) {
    const { error } = await bucket.upload(path, blob, { contentType: record.mime, upsert: true, cacheControl: "3600" });
    if (error) throw error;
  }
  const result = await record_({
    id: record.id,
    entity_type: record.entityType,
    entity_id: record.entityId,
    storage_path: storagePath,
    thumb_path: thumbPath,
    width: record.width,
    height: record.height,
    bytes: record.full.size,
    taken_at: record.takenAt,
  });
  if (!result.ok) throw new Error(result.error);
}

/**
 * Photos whose entity is still waiting in the offline write queue (a meal created offline) are held back until
 * that entity exists on the server.
 */
let gate: ((entityId: string) => Promise<boolean>) | null = null;
export function setPhotoGate(fn: ((entityId: string) => Promise<boolean>) | null): void {
  gate = fn;
}

/** Uploads everything queued, one at a time. Safe to call often: runs once, and again if asked meanwhile. */
export async function processQueue(): Promise<void> {
  if (!recorder) return;
  if (running) {
    again = true;
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  running = true;
  let failed = false;
  try {
    do {
      again = false;
      for (const record of await listQueued()) {
        if (gate && (await gate(record.entityId))) continue;
        try {
          await uploadOne(record, recorder);
          await remove(record.id);
          unseenUploads.add(record.entityId);
          window.dispatchEvent(new CustomEvent(`${EVENT}:uploaded`, { detail: { entityId: record.entityId } }));
        } catch {
          failed = true;
          await put({ ...record, attempts: record.attempts + 1 });
        }
        notify();
      }
    } while (again);
  } finally {
    running = false;
  }
  if (failed && !retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void processQueue();
    }, RETRY_MS);
  }
}

/** Entities with an upload that no mounted page has picked up yet (it may finish before the page mounts). */
const unseenUploads = new Set<string>();

/**
 * Calls `cb` when a queued photo of `entityId` is stored, including one stored before this call, so the
 * page can refresh to show the server copy.
 */
export function subscribeUploaded(entityId: string, cb: () => void): () => void {
  if (unseenUploads.delete(entityId)) cb();
  const handler = (e: Event) => {
    if ((e as CustomEvent<{ entityId: string }>).detail.entityId !== entityId) return;
    unseenUploads.delete(entityId);
    cb();
  };
  window.addEventListener(`${EVENT}:uploaded`, handler);
  return () => window.removeEventListener(`${EVENT}:uploaded`, handler);
}

/** Starts the queue once per page load: drain now and whenever the network comes back. */
export function startPhotoQueue(record: RecordPhoto): void {
  recorder = record;
  if (started) return;
  started = true;
  window.addEventListener("online", () => void processQueue());
  void processQueue();
}
