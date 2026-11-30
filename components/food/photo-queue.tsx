"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CloudUpload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { recordPhotoAction, sweepDeletedPhotosAction } from "@/app/(app)/meal/actions";
import { listQueued, processQueue, queuePhoto, startPhotoQueue, subscribeQueue } from "@/lib/photos/queue";

/**
 * Starts the photo upload queue on app load (FR-MOB-7) and removes files of photos deleted past their undo
 * window that a closed app never purged. Mounted once in the app layout.
 */
export function PhotoQueueRunner() {
  useEffect(() => {
    startPhotoQueue(recordPhotoAction);
    if (navigator.onLine) void sweepDeletedPhotosAction().catch(() => undefined);
  }, []);
  return null;
}

/** Compress + queue a photo for a meal; the upload continues in the background. */
export function queueMealPhoto(file: Blob, target: { userId: string; mealId: string }): Promise<void> {
  startPhotoQueue(recordPhotoAction);
  return queuePhoto(file, { userId: target.userId, entityType: "meal", entityId: target.mealId });
}

export type PendingPhoto = { id: string; entityId: string; url: string; attempts: number };

/** Photos still in the queue (optionally for one meal), with local preview URLs. */
export function usePendingPhotos(entityId?: string): PendingPhoto[] {
  const [items, setItems] = useState<PendingPhoto[]>([]);
  useEffect(() => {
    let alive = true;
    let urls: string[] = [];
    async function load() {
      const queued = (await listQueued()).filter((r) => !entityId || r.entityId === entityId);
      if (!alive) return;
      for (const u of urls) URL.revokeObjectURL(u);
      urls = queued.map((r) => URL.createObjectURL(r.thumb));
      setItems(queued.map((r, i) => ({ id: r.id, entityId: r.entityId, url: urls[i]!, attempts: r.attempts })));
    }
    void load();
    const unsubscribe = subscribeQueue(() => void load());
    return () => {
      alive = false;
      unsubscribe();
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [entityId]);
  return items;
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

/** "N photos waiting" while uploads are queued; tap retries now. */
export function PendingPhotosBadge() {
  const pending = usePendingPhotos();
  const online = useOnline();
  if (pending.length === 0) return null;
  const label = `${pending.length} photo${pending.length === 1 ? "" : "s"} waiting`;
  return (
    <button
      type="button"
      onClick={() => void processQueue()}
      className="-my-2 flex min-h-11 items-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      aria-label={`${label}${online ? ", retry now" : ", offline"}`}
    >
      <Badge variant="secondary" className="gap-1">
        <CloudUpload className="size-3.5" aria-hidden />
        {label}
      </Badge>
    </button>
  );
}
