"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { recordPhotoAction } from "@/app/(app)/meal/actions";
import { listQueued, queuePhoto, startPhotoQueue, subscribeQueue } from "@/lib/photos/queue";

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
