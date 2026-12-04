"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { recordPhotoAction } from "@/app/(app)/meal/actions";
import { todayPhotoTargetAction } from "@/components/offline/actions";
import { queuePhoto, startPhotoQueue } from "@/lib/photos/queue";
import { cn } from "@/lib/utils";

/**
 * Photo of the day (FR-GYM-9): the same pipeline as meal photos (on-device WebP + thumbnail, EXIF dropped,
 * IndexedDB queue with retry), attached to a day instead of a meal.
 */
export function queueDayPhoto(file: Blob, target: { userId: string; dayId: string }): Promise<void> {
  startPhotoQueue(recordPhotoAction);
  return queuePhoto(file, { userId: target.userId, entityType: "day", entityId: target.dayId });
}

type Target = { userId: string; dayId: string; date: string };
const TARGET_KEY = "daylog:today-photo-target";

/** Remembers today's day so a quick-add photo taken offline still knows where it belongs. */
export function rememberTodayTarget(target: Target): void {
  try {
    localStorage.setItem(TARGET_KEY, JSON.stringify(target));
  } catch {
    // Private mode: offline quick add then asks to try again online.
  }
}

function rememberedTarget(): Target | null {
  try {
    const raw = localStorage.getItem(TARGET_KEY);
    const t = raw ? (JSON.parse(raw) as Partial<Target>) : null;
    return t?.userId && t.dayId && t.date ? (t as Target) : null;
  } catch {
    return null;
  }
}

async function todayTarget(): Promise<Target | null> {
  const result = await todayPhotoTargetAction();
  if (result.ok) {
    rememberTodayTarget(result.data);
    return result.data;
  }
  // Offline: the last day Today showed (it may be yesterday's if the day rolled over while offline).
  return rememberedTarget();
}

/** Camera-first "Photo of the day" for the quick-add sheet: opens the rear camera, then queues the photo. */
export function DayPhotoCameraLabel({
  children,
  className,
  onPicked,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  onPicked?: () => void;
  "data-quick-add"?: string;
}) {
  const [pending, setPending] = useState(false);
  async function add(file: File) {
    setPending(true);
    try {
      const target = await todayTarget();
      if (!target) {
        toast.error("Open Today once while online, then try again.");
        return;
      }
      await queueDayPhoto(file, target);
      toast.success("Photo of the day added", { description: "Add a caption from Today's Day photos card." });
    } catch {
      toast.error("Could not read that photo. Try another one.");
    } finally {
      setPending(false);
    }
  }
  return (
    <label
      className={cn("cursor-pointer has-focus-visible:ring-3 has-focus-visible:ring-ring/50", className)}
      {...rest}
    >
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={pending}
        aria-label="Take a photo of the day"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (!file) return;
          onPicked?.();
          void add(file);
        }}
      />
      {children}
    </label>
  );
}
