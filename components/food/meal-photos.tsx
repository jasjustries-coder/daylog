"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CloudOff, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { deletePhotoAction, purgePhotoAction, restorePhotoAction } from "@/components/offline/actions";
import { subscribeUploaded } from "@/lib/photos/queue";
import type { SignedPhoto } from "@/lib/services/photos";
import { BottomSheet } from "./bottom-sheet";
import { queueMealPhoto, useOnline, usePendingPhotos } from "./photo-queue";
import { deleteWithUndo } from "./undo";

const TILE = "relative size-24 shrink-0 overflow-hidden rounded-xl bg-muted";

/** Meal photos: uploaded ones (signed thumbnails), ones still in the queue (local preview), add and delete. */
export function MealPhotos({ mealId, userId, photos }: { mealId: string; userId: string; photos: SignedPhoto[] }) {
  const router = useRouter();
  const pending = usePendingPhotos(mealId);
  const online = useOnline();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<SignedPhoto | null>(null);

  // When a queued photo of this meal lands, load the server copy.
  useEffect(() => subscribeUploaded(mealId, () => router.refresh()), [mealId, router]);

  const visible = photos.filter((p) => !hidden.has(p.id));
  const setHiddenId = (id: string, hide: boolean) =>
    setHidden((s) => {
      const next = new Set(s);
      if (hide) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <section aria-label="Photos" className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {visible.map((p) => (
          <li key={p.id} className={TILE}>
            <button
              type="button"
              className="size-full"
              onClick={() => setViewing(p)}
              aria-label="Open photo"
              disabled={!p.thumbUrl}
            >
              {p.thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.thumbUrl} alt="Meal photo" className="size-full object-cover" decoding="async" />
              )}
            </button>
            <button
              type="button"
              aria-label="Delete photo"
              className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5"
              onClick={() =>
                void deleteWithUndo({
                  message: "Photo deleted",
                  remove: () => deletePhotoAction(p.id),
                  restore: () => restorePhotoAction(p.id),
                  purge: () => purgePhotoAction(p.id),
                  onRemoved: () => setHiddenId(p.id, true),
                  onRestored: () => setHiddenId(p.id, false),
                })
              }
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-black/60 text-white">
                <X className="size-4" aria-hidden />
              </span>
            </button>
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.id} className={TILE} aria-label={online ? "Photo uploading" : "Photo waiting for network"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="size-full object-cover opacity-70" />
            <span className="absolute inset-0 flex items-center justify-center">
              {online ? (
                <Loader2 className="size-6 animate-spin text-white drop-shadow" aria-hidden />
              ) : (
                <CloudOff className="size-6 text-white drop-shadow" aria-hidden />
              )}
            </span>
          </li>
        ))}
        <li>
          <label
            className={`${TILE} flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-border bg-transparent text-sm text-muted-foreground hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50`}
          >
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Add a photo"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                queueMealPhoto(file, { userId, mealId }).catch(() =>
                  toast.error("Could not read that photo. Try another one."),
                );
              }}
            />
            <Camera className="size-5" aria-hidden />
            Add photo
          </label>
        </li>
      </ul>
      {pending.length > 0 && !online && (
        <p className="text-sm text-muted-foreground">Offline: photos will upload when you are back online.</p>
      )}
      <BottomSheet open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} title="Meal photo">
        {viewing?.url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={viewing.url}
            alt="Meal photo, full size"
            width={viewing.width ?? undefined}
            height={viewing.height ?? undefined}
            className="mx-auto h-auto max-h-[70dvh] w-auto max-w-full rounded-xl object-contain"
          />
        )}
      </BottomSheet>
    </section>
  );
}
