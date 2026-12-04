"use client";

import { startTransition, useMemo, useOptimistic } from "react";
import { toast } from "sonner";
import { setMoodEnergy } from "@/components/offline/actions";
import { usePendingOps } from "@/components/offline/sync";
import { overlayMoodEnergy } from "@/lib/offline-overlay";
import { RatingPicker } from "./rating-picker";

type Values = { mood: number | null; energy: number | null };

/** Mood and energy 1–5 for a day, saved on tap with an optimistic update (FR-JRNL-2). */
export function MoodEnergyPicker({ dayId, mood, energy }: { dayId: string } & Values) {
  const ops = usePendingOps();
  const base = useMemo(() => overlayMoodEnergy({ mood, energy }, ops, dayId), [mood, energy, ops, dayId]);
  const [values, setValues] = useOptimistic<Values, Partial<Values>>(base, (state, patch) => ({
    ...state,
    ...patch,
  }));

  function save(patch: Partial<Values>) {
    startTransition(async () => {
      setValues(patch);
      const result = await setMoodEnergy(dayId, patch);
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <RatingPicker label="Mood" value={values.mood} onChange={(v) => save({ mood: v })} low="Low" high="Great" />
      <RatingPicker
        label="Energy"
        value={values.energy}
        onChange={(v) => save({ energy: v })}
        low="Drained"
        high="Energised"
      />
    </div>
  );
}
