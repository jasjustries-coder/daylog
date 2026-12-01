"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { finishWorkout, saveWorkoutDetails } from "@/components/offline/actions";
import { Field, NativeSelect, NumberInput, TextInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { WorkoutType } from "@/lib/calories";
import { WORKOUT_TYPES } from "@/lib/schemas/settings";
import { workoutDetailsSchema } from "@/lib/schemas/workouts";
import type { Workout } from "@/lib/services/workouts";
import { cn } from "@/lib/utils";
import { WORKOUT_TYPE_LABEL, parseNumberInput } from "@/lib/workouts";
import { fromZonedInput, toZonedInput } from "@/lib/zoned-time";

const RPE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Finish (or edit after the fact): times, session RPE, notes, watch kcal (FR-GYM-2/8). */
export function WorkoutDetailsForm({
  workout,
  timeZone,
  hasWeight,
  mode,
  onDone,
}: {
  workout: Workout;
  timeZone: string;
  hasWeight: boolean;
  mode: "finish" | "edit";
  onDone: () => void;
}) {
  const [type, setType] = useState<WorkoutType>(workout.type as WorkoutType);
  const [start, setStart] = useState(toZonedInput(workout.started_at, timeZone));
  const [end, setEnd] = useState(toZonedInput(workout.ended_at ?? (mode === "finish" ? new Date() : null), timeZone));
  const [rpe, setRpe] = useState<number | null>(workout.rpe);
  const [kcal, setKcal] = useState(workout.kcal_override != null ? String(workout.kcal_override) : "");
  const [notes, setNotes] = useState(workout.notes ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit() {
    const startIso = start ? fromZonedInput(start, timeZone) : null;
    const endIso = end ? fromZonedInput(end, timeZone) : null;
    const local: Record<string, string> = {};
    if (start && !startIso) local.started_at = "Enter a valid time";
    if (end && !endIso) local.ended_at = "Enter a valid time";
    const input = {
      type,
      started_at: startIso,
      ended_at: endIso,
      rpe,
      notes,
      kcal_override: parseNumberInput(kcal),
    };
    const parsed = workoutDetailsSchema.safeParse(input);
    if (!parsed.success) for (const i of parsed.error.issues) local[String(i.path[0])] ??= i.message;
    if (Object.keys(local).length > 0) return setErrors(local);

    setPending(true);
    const result =
      mode === "finish" ? await finishWorkout(workout.id, input) : await saveWorkoutDetails(workout.id, input);
    setPending(false);
    if (!result.ok) {
      setErrors(result.fieldErrors ?? {});
      toast.error(result.error);
      return;
    }
    toast.success(mode === "finish" ? "Workout finished" : "Workout saved");
    onDone();
  }

  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Session RPE (how hard, 1–10)</legend>
        <div className="grid grid-cols-5 gap-1.5">
          {RPE_VALUES.map((n) => (
            <Button
              key={n}
              type="button"
              variant={rpe === n ? "default" : "outline"}
              aria-pressed={rpe === n}
              aria-label={`RPE ${n}`}
              className="h-11 tabular-nums"
              onClick={() => setRpe(rpe === n ? null : n)}
            >
              {n}
            </Button>
          ))}
        </div>
        {errors.rpe && <p className="text-xs text-destructive">{errors.rpe}</p>}
      </fieldset>

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <Field id="workout-start" label="Start" error={errors.started_at}>
          <TextInput
            id="workout-start"
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field id="workout-end" label="End" error={errors.ended_at}>
          <TextInput id="workout-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field id="workout-type" label="Type" error={errors.type}>
          <NativeSelect id="workout-type" value={type} onChange={(e) => setType(e.target.value as WorkoutType)}>
            {WORKOUT_TYPES.map((t) => (
              <option key={t} value={t}>
                {WORKOUT_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id="workout-kcal"
          label="kcal from your watch"
          error={errors.kcal_override}
          hint="Optional; replaces the estimate."
        >
          <NumberInput id="workout-kcal" value={kcal} onChange={(e) => setKcal(e.target.value)} />
        </Field>
      </div>

      {!hasWeight && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          No body weight yet, so there is no kcal estimate.{" "}
          <Link href="/settings/profile" className="font-medium underline underline-offset-4">
            Set your weight in Settings
          </Link>
          .
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="workout-notes">Notes</Label>
        <Textarea
          id="workout-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          maxLength={4000}
          className={cn("text-base")}
        />
      </div>

      <Button type="submit" className="h-11" disabled={pending}>
        {mode === "finish" ? "Finish workout" : "Save"}
      </Button>
    </form>
  );
}
