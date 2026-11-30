"use client";

import { useState } from "react";
import { Dumbbell } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { createExercise, deleteExercise, restoreExercise, updateExercise } from "@/app/(app)/settings/actions";
import { MET_DEFAULTS, WORKOUT_TYPES, exerciseSchema } from "@/lib/schemas/settings";
import type { Exercise } from "@/lib/services/libraries";
import { Field, NativeSelect, NumberInput, TextInput, numberToString, toNumberOrNull } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

const TYPE_LABEL: Record<(typeof WORKOUT_TYPES)[number], string> = {
  strength: "Strength",
  cardio: "Cardio",
  sport: "Sport",
  mobility: "Mobility",
};

const MUSCLE_GROUPS = ["Chest", "Back", "Shoulders", "Biceps", "Triceps", "Legs", "Glutes", "Core", "Full body"];

export function ExercisesEditor({ items }: { items: Exercise[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Exercise"
      actions={{ create: createExercise, update: updateExercise, remove: deleteExercise, restore: restoreExercise }}
      renderItem={(x) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{x.name}</span>
          <span className="truncate text-sm text-muted-foreground">
            {[TYPE_LABEL[x.type as keyof typeof TYPE_LABEL] ?? x.type, x.muscle_group, `MET ${x.met}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      )}
      renderForm={(props) => <ExerciseForm {...props} />}
      empty={
        <EmptyState
          icon={Dumbbell}
          title="No exercises yet"
          description="Add the exercises you do; you can also add them while logging."
        />
      }
    />
  );
}

function ExerciseForm({ item, save, onSaved }: FormRenderProps<Exercise>) {
  const [name, setName] = useState(item?.name ?? "");
  const [muscle, setMuscle] = useState(item?.muscle_group ?? "");
  const [type, setType] = useState<(typeof WORKOUT_TYPES)[number]>(
    (item?.type as (typeof WORKOUT_TYPES)[number] | undefined) ?? "strength",
  );
  const [met, setMet] = useState(numberToString(item?.met ?? MET_DEFAULTS.strength));
  const [metTouched, setMetTouched] = useState(Boolean(item));
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const input = { name, muscle_group: muscle, type, met: toNumberOrNull(met) };
        const parsed = exerciseSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="exercise-name" label="Name" error={errors.name}>
        <TextInput id="exercise-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </Field>
      <Field id="exercise-muscle" label="Muscle group (optional)" error={errors.muscle_group}>
        <TextInput
          id="exercise-muscle"
          value={muscle}
          onChange={(e) => setMuscle(e.target.value)}
          list="muscle-groups"
          maxLength={40}
        />
        <datalist id="muscle-groups">
          {MUSCLE_GROUPS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="exercise-type" label="Type" error={errors.type}>
          <NativeSelect
            id="exercise-type"
            value={type}
            onChange={(e) => {
              const next = e.target.value as (typeof WORKOUT_TYPES)[number];
              setType(next);
              if (!metTouched) setMet(numberToString(MET_DEFAULTS[next]));
            }}
          >
            {WORKOUT_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="exercise-met" label="MET" error={errors.met} hint="Used for the kcal estimate.">
          <NumberInput
            id="exercise-met"
            decimal
            value={met}
            onChange={(e) => {
              setMet(e.target.value);
              setMetTouched(true);
            }}
          />
        </Field>
      </div>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
