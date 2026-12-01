"use client";

import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { createExerciseInline } from "@/components/offline/actions";
import {
  Field,
  NativeSelect,
  NumberInput,
  TextInput,
  numberToString,
  toNumberOrNull,
} from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import type { WorkoutType } from "@/lib/calories";
import { MET_DEFAULTS, WORKOUT_TYPES, exerciseSchema } from "@/lib/schemas/settings";
import type { SetExercise } from "@/lib/services/workouts";
import { WORKOUT_TYPE_LABEL } from "@/lib/workouts";

const MUSCLE_GROUPS = ["Chest", "Back", "Shoulders", "Biceps", "Triceps", "Legs", "Glutes", "Core", "Full body"];

/** FR-GYM-4: searchable exercise library with an inline "new exercise" form. */
export function ExercisePicker({
  library,
  defaultType,
  excludeIds,
  onPick,
}: {
  library: SetExercise[];
  defaultType: WorkoutType;
  excludeIds: ReadonlySet<string>;
  onPick: (exercise: SetExercise) => void;
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return library
      .filter((x) => !excludeIds.has(x.id))
      .filter((x) => !q || x.name.toLowerCase().includes(q) || (x.muscle_group ?? "").toLowerCase().includes(q));
  }, [library, query, excludeIds]);

  if (creating) {
    return <NewExerciseForm initialName={query.trim()} defaultType={defaultType} onCreated={onPick} />;
  }

  return (
    <div className="flex flex-col gap-3 pb-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <TextInput
          type="search"
          aria-label="Search exercises"
          placeholder="Search exercises"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-9"
          autoComplete="off"
        />
      </div>
      <Button variant="outline" className="h-11 justify-start" onClick={() => setCreating(true)}>
        <Plus aria-hidden />
        <span className="truncate">{query.trim() ? `New exercise “${query.trim()}”` : "New exercise"}</span>
      </Button>
      {matches.length === 0 ? (
        <p className="px-1 py-4 text-center text-sm text-muted-foreground">
          {library.length === 0
            ? "Your exercise library is empty. Add your first exercise above."
            : "No match. Add it as a new exercise above."}
        </p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Exercises">
          {matches.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => onPick(x)}
                className="flex min-h-12 w-full min-w-0 flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="w-full truncate font-medium">{x.name}</span>
                <span className="w-full truncate text-sm text-muted-foreground">
                  {[WORKOUT_TYPE_LABEL[x.type as WorkoutType] ?? x.type, x.muscle_group].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NewExerciseForm({
  initialName,
  defaultType,
  onCreated,
}: {
  initialName: string;
  defaultType: WorkoutType;
  onCreated: (exercise: SetExercise) => void;
}) {
  const [name, setName] = useState(initialName);
  const [muscle, setMuscle] = useState("");
  const [type, setType] = useState<WorkoutType>(defaultType);
  const [met, setMet] = useState(numberToString(MET_DEFAULTS[defaultType]));
  const [metTouched, setMetTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const input = { name, muscle_group: muscle, type, met: toNumberOrNull(met) };
        const parsed = exerciseSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        setPending(true);
        const result = await createExerciseInline(input);
        setPending(false);
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.error);
          return;
        }
        toast.success("Exercise added to your library");
        onCreated(result.data);
      }}
    >
      <Field id="new-exercise-name" label="Name" error={errors.name}>
        <TextInput
          id="new-exercise-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          maxLength={80}
        />
      </Field>
      <Field id="new-exercise-muscle" label="Muscle group (optional)" error={errors.muscle_group}>
        <TextInput
          id="new-exercise-muscle"
          value={muscle}
          onChange={(e) => setMuscle(e.target.value)}
          list="new-exercise-muscles"
          maxLength={40}
        />
        <datalist id="new-exercise-muscles">
          {MUSCLE_GROUPS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="new-exercise-type" label="Type" error={errors.type}>
          <NativeSelect
            id="new-exercise-type"
            value={type}
            onChange={(e) => {
              const next = e.target.value as WorkoutType;
              setType(next);
              if (!metTouched) setMet(numberToString(MET_DEFAULTS[next]));
            }}
          >
            {WORKOUT_TYPES.map((t) => (
              <option key={t} value={t}>
                {WORKOUT_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="new-exercise-met" label="MET" error={errors.met} hint="For the kcal estimate.">
          <NumberInput
            id="new-exercise-met"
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
        Save exercise
      </Button>
    </form>
  );
}
