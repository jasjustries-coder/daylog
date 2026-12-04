"use client";

import { useMemo } from "react";
import { Camera } from "lucide-react";
import { usePendingOps } from "@/components/offline/sync";
import type { DaySettings } from "@/lib/day";
import { formatTime24 } from "@/lib/meals";
import { pendingMeals } from "@/lib/offline-overlay";
import { usePendingPhotos } from "./photo-queue";

/** Meals started offline on this day (FR-MOB-7): shown until they reach the server, then the real row replaces them. */
export function PendingMeals({ date, settings }: { date: string; settings: DaySettings }) {
  const ops = usePendingOps();
  const photos = usePendingPhotos();
  const meals = useMemo(() => pendingMeals(ops, { dayId: "", date, settings }), [ops, date, settings]);
  if (meals.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Meals waiting to sync">
      {meals.map((m) => {
        const photo = photos.find((p) => p.entityId === m.id);
        return (
          <li key={m.id} className="flex min-h-14 items-center gap-3 rounded-xl p-1 pr-2">
            {photo ? (
              // Local preview of the queued photo (an object URL).
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.url} alt="Meal photo" className="size-12 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Camera className="size-5" aria-hidden />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">New meal</span>
              <span className="truncate text-sm text-muted-foreground tabular-nums">
                {formatTime24(m.at, settings.timezone)} · <span className="text-primary">Waiting to sync</span>
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
