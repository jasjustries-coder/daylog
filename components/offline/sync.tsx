"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CloudOff, CloudUpload } from "lucide-react";
import { recordPhotoAction, sweepDeletedPhotosAction } from "@/app/(app)/meal/actions";
import { usePendingPhotos, useOnline } from "@/components/food/photo-queue";
import { Badge } from "@/components/ui/badge";
import { waitingLabel, type QueuedOp } from "@/lib/offline-queue";
import { getOpsSnapshot, getServerOpsSnapshot, opStore, subscribeOps } from "@/lib/offline-store";
import { setPhotoGate, startPhotoQueue } from "@/lib/photos/queue";
import { afterLoadIdle, preloadDeferred } from "@/lib/deferred";
// Registers every queueable action so queued ops can be replayed from any page.
import "./actions";
import { setOnApplied, syncNow } from "./queue";

const SYNC_EVERY_MS = 30_000;

/** Queued offline changes, live (empty during server render). */
export function usePendingOps(): QueuedOp[] {
  return useSyncExternalStore(subscribeOps, getOpsSnapshot, getServerOpsSnapshot);
}

/**
 * Mounted once in the app layout: replays queued changes and uploads queued photos on app load, when the
 * network comes back, when the app returns to the foreground and every 30 s (FR-MOB-7).
 */
export function OfflineSync() {
  const router = useRouter();
  useEffect(() => {
    // A photo of a meal created offline waits until that meal exists on the server.
    setPhotoGate(async (entityId) => (await opStore.all()).some((op) => op.id === entityId));
    startPhotoQueue(recordPhotoAction);
    // Housekeeping, so it waits until the page has painted.
    const cancelSweep = afterLoadIdle(() => {
      if (navigator.onLine) void sweepDeletedPhotosAction().catch(() => undefined);
    });
    setOnApplied(() => router.refresh());

    const onOnline = () => void syncNow({ resetBackoff: true });
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncNow();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const interval = setInterval(() => void syncNow(), SYNC_EVERY_MS);
    void syncNow();
    const cancelPreload = preloadDeferred();
    return () => {
      cancelPreload();
      cancelSweep();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(interval);
      setOnApplied(null);
    };
  }, [router]);
  return null;
}

/** One badge for everything waiting: "3 changes and 1 photo waiting". Tap retries now. */
export function PendingChangesBadge() {
  const ops = usePendingOps();
  const photos = usePendingPhotos();
  const online = useOnline();
  const label = waitingLabel(ops.length, photos.length);
  if (!label) return null;
  const Icon = online ? CloudUpload : CloudOff;
  return (
    <button
      type="button"
      onClick={() => void syncNow({ resetBackoff: true })}
      className="flex min-h-11 items-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      aria-label={`${label}${online ? ", sync now" : ", offline"}`}
      data-testid="pending-changes"
    >
      <Badge variant="secondary" className="gap-1">
        <Icon className="size-3.5" aria-hidden />
        {online ? label : `Offline · ${label}`}
      </Badge>
    </button>
  );
}
