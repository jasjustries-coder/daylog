"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CloudOff, Loader2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  deletePhotoAction,
  purgePhotoAction,
  restorePhotoAction,
  setPhotoCaptionAction,
} from "@/components/offline/actions";
import { BottomSheet } from "@/components/food/bottom-sheet";
import { useOnline, usePendingPhotos } from "@/components/food/photo-queue";
import { deleteWithUndo } from "@/components/food/undo";
import { Field } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { subscribeUploaded } from "@/lib/photos/queue";
import type { SignedPhoto } from "@/lib/services/photos";
import { queueDayPhoto, rememberTodayTarget } from "./day-photo-capture";

/**
 * Photos of a day with optional captions (FR-GYM-9): add (camera first), open full size, caption, delete with
 * Undo. Used on Today and on the Day view.
 */
export function DayPhotos({
  dayId,
  userId,
  date,
  photos,
  isToday = false,
}: {
  dayId: string;
  userId: string;
  date: string;
  photos: SignedPhoto[];
  isToday?: boolean;
}) {
  const router = useRouter();
  const pending = usePendingPhotos(dayId);
  const online = useOnline();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<SignedPhoto | null>(null);

  useEffect(() => subscribeUploaded(dayId, () => router.refresh()), [dayId, router]);
  useEffect(() => {
    if (isToday) rememberTodayTarget({ dayId, userId, date });
  }, [isToday, dayId, userId, date]);

  const visible = photos.filter((p) => !hidden.has(p.id));
  const setHiddenId = (id: string, hide: boolean) =>
    setHidden((s) => {
      const next = new Set(s);
      if (hide) next.add(id);
      else next.delete(id);
      return next;
    });

  function remove(p: SignedPhoto) {
    setViewing(null);
    void deleteWithUndo({
      message: "Photo deleted",
      remove: () => deletePhotoAction(p.id),
      restore: () => restorePhotoAction(p.id),
      purge: () => purgePhotoAction(p.id),
      onRemoved: () => setHiddenId(p.id, true),
      onRestored: () => setHiddenId(p.id, false),
    });
  }

  return (
    <div className="flex flex-col gap-2" data-testid="day-photos">
      <ul className="grid grid-cols-3 gap-2" aria-label="Day photos">
        {visible.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col gap-1" data-photo-id={p.id}>
            <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
              <button
                type="button"
                className="size-full"
                onClick={() => setViewing(p)}
                aria-label={p.caption ? `Open photo: ${p.caption}` : "Open photo"}
                disabled={!p.thumbUrl}
              >
                {p.thumbUrl && (
                  // Signed URL from the private bucket; next/image would proxy and cache it.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.thumbUrl}
                    alt={p.caption ?? "Day photo"}
                    className="size-full object-cover"
                    decoding="async"
                  />
                )}
              </button>
              <button
                type="button"
                aria-label="Delete photo"
                className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5"
                onClick={() => remove(p)}
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-black/60 text-white">
                  <X className="size-4" aria-hidden />
                </span>
              </button>
            </div>
            {p.caption && <p className="line-clamp-2 text-xs text-muted-foreground">{p.caption}</p>}
          </li>
        ))}
        {pending.map((p) => (
          <li
            key={p.id}
            className="relative aspect-square overflow-hidden rounded-xl bg-muted"
            aria-label={online ? "Photo uploading" : "Photo waiting for network"}
          >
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
          <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border p-1 text-center text-sm text-muted-foreground hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Add a day photo"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                queueDayPhoto(file, { userId, dayId }).catch(() =>
                  toast.error("Could not read that photo. Try another one."),
                );
              }}
            />
            <Camera className="size-5" aria-hidden />
            Add photo
          </label>
        </li>
      </ul>
      {visible.length === 0 && pending.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {isToday ? "Snap one moment worth remembering today." : "No photos for this day."}
        </p>
      )}
      {pending.length > 0 && !online && (
        <p className="text-sm text-muted-foreground">Offline: photos will upload when you are back online.</p>
      )}
      <BottomSheet open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} title="Day photo">
        {viewing && (
          <PhotoDetail
            photo={viewing}
            onSaved={(caption) => setViewing((v) => (v ? { ...v, caption } : v))}
            onDelete={() => remove(viewing)}
          />
        )}
      </BottomSheet>
    </div>
  );
}

function PhotoDetail({
  photo,
  onSaved,
  onDelete,
}: {
  photo: SignedPhoto;
  onSaved: (caption: string | null) => void;
  onDelete: () => void;
}) {
  const [caption, setCaption] = useState(photo.caption ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const dirty = caption.trim() !== (photo.caption ?? "");

  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        try {
          const result = await setPhotoCaptionAction(photo.id, caption);
          if (result.ok) {
            setError(undefined);
            onSaved(result.data.caption);
            toast.success("Caption saved");
          } else {
            setError(result.fieldErrors?.[""] ?? result.error);
          }
        } finally {
          setPending(false);
        }
      }}
    >
      {photo.url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.url}
          alt={photo.caption ?? "Day photo, full size"}
          width={photo.width ?? undefined}
          height={photo.height ?? undefined}
          className="mx-auto h-auto max-h-[55dvh] w-auto max-w-full rounded-xl object-contain"
        />
      )}
      <Field id="photo-caption" label="Caption (optional)" error={error}>
        <Textarea
          id="photo-caption"
          value={caption}
          maxLength={300}
          rows={2}
          placeholder="What was this moment?"
          onChange={(e) => setCaption(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-11 gap-2" onClick={onDelete}>
          <Trash2 aria-hidden /> Delete
        </Button>
        <Button type="submit" className="h-11" disabled={!dirty || pending}>
          Save caption
        </Button>
      </div>
    </form>
  );
}
