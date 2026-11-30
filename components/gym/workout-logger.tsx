"use client";

import { startTransition, useId, useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flag, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  addSet,
  deleteSet,
  deleteWorkout,
  lastSetValues,
  restoreSet,
  restoreWorkout,
  updateSet,
} from "@/app/(app)/workout/actions";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { WorkoutType } from "@/lib/calories";
import { setSchema } from "@/lib/schemas/workouts";
import type { SetExercise, Workout } from "@/lib/services/workouts";
import {
  describeSet,
  fromDraft,
  nextSetPrefill,
  setKind,
  toDraft,
  workoutKcal,
  workoutMinutes,
  type SetDraft,
  type SetKind,
  type SetValues,
} from "@/lib/workouts";
import { BottomSheet } from "./bottom-sheet";
import { ExercisePicker } from "./exercise-picker";
import { RpeField, SetFields } from "./set-fields";
import { WorkoutDetailsForm } from "./workout-details-form";

export type UiSet = SetValues & {
  id: string;
  exercise_id: string;
  set_no: number;
  exercise: SetExercise;
  temp?: boolean;
};

type Change = { type: "add"; set: UiSet } | { type: "update"; set: UiSet } | { type: "remove"; id: string };

type PendingExercise = { exercise: SetExercise; last: SetValues | null };

function validate(values: SetValues): string | null {
  const parsed = setSchema.safeParse(values);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "Check the values");
}

/** Workout screen (FR-GYM-2/3/4/8): exercise cards with set rows, add exercise, finish with RPE and kcal. */
export function WorkoutLogger({
  workout,
  sets,
  library,
  timeZone,
  hasWeight,
}: {
  workout: Workout;
  sets: UiSet[];
  library: SetExercise[];
  timeZone: string;
  hasWeight: boolean;
}) {
  const router = useRouter();
  const [optimisticSets, apply] = useOptimistic(sets, (state: UiSet[], change: Change) => {
    if (change.type === "remove") return state.filter((s) => s.id !== change.id);
    if (change.type === "update") return state.map((s) => (s.id === change.set.id ? change.set : s));
    return [...state, change.set];
  });
  const [pendingExercises, setPendingExercises] = useState<PendingExercise[]>([]);
  const [created, setCreated] = useState<SetExercise[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState<UiSet | null>(null);
  const finished = Boolean(workout.ended_at);

  // Cards: exercises in the order of their first set, then exercises picked but not logged yet.
  const cards = useMemo(() => {
    const order: { exercise: SetExercise; sets: UiSet[]; last: SetValues | null }[] = [];
    const byId = new Map<string, (typeof order)[number]>();
    for (const s of optimisticSets) {
      let card = byId.get(s.exercise_id);
      if (!card) {
        card = { exercise: s.exercise, sets: [], last: null };
        byId.set(s.exercise_id, card);
        order.push(card);
      }
      card.sets.push(s);
    }
    for (const p of pendingExercises) {
      if (!byId.has(p.exercise.id)) order.push({ exercise: p.exercise, sets: [], last: p.last });
    }
    return order;
  }, [optimisticSets, pendingExercises]);

  const fullLibrary = useMemo(() => {
    const ids = new Set(library.map((x) => x.id));
    return [...library, ...created.filter((x) => !ids.has(x.id))].sort((a, b) => a.name.localeCompare(b.name));
  }, [library, created]);
  const onCard = useMemo(() => new Set(cards.map((c) => c.exercise.id)), [cards]);

  async function pick(exercise: SetExercise) {
    setPickerOpen(false);
    if (!library.some((x) => x.id === exercise.id)) setCreated((c) => [...c, exercise]);
    let last: SetValues | null = null;
    try {
      last = await lastSetValues(exercise.id, workout.id);
    } catch {
      last = null;
    }
    setPendingExercises((p) => [...p.filter((x) => x.exercise.id !== exercise.id), { exercise, last }]);
  }

  function logSet(exercise: SetExercise, values: SetValues, setNo: number) {
    startTransition(async () => {
      apply({
        type: "add",
        set: { ...values, id: `temp-${Date.now()}`, exercise_id: exercise.id, set_no: setNo, exercise, temp: true },
      });
      const result = await addSet({ workout_id: workout.id, exercise_id: exercise.id }, values);
      if (!result.ok) toast.error(result.error);
    });
  }

  function saveSet(set: UiSet, values: SetValues) {
    startTransition(async () => {
      apply({ type: "update", set: { ...set, ...values } });
      const result = await updateSet(set.id, values);
      if (!result.ok) toast.error(result.error);
      else toast.success("Set saved");
    });
  }

  function removeSet(set: UiSet) {
    startTransition(async () => {
      apply({ type: "remove", id: set.id });
      const result = await deleteSet(set.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast("Set deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              apply({ type: "add", set });
              const restored = await restoreSet(set.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  async function removeWorkout() {
    const result = await deleteWorkout(workout.id);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    router.push("/");
    toast("Workout deleted", {
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          const restored = await restoreWorkout(workout.id);
          if (!restored.ok) toast.error(restored.error);
          else toast.success("Workout restored");
        },
      },
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {finished && <WorkoutSummary workout={workout} hasWeight={hasWeight} onEdit={() => setDetailsOpen(true)} />}

      {cards.length === 0 ? (
        <EmptyState
          title="No exercises yet"
          description="Add an exercise, then log each set with reps and weight, or time and distance."
        />
      ) : (
        <ul className="flex flex-col gap-4" aria-label="Exercises in this workout">
          {cards.map((card) => (
            <li key={card.exercise.id}>
              <ExerciseCard
                exercise={card.exercise}
                sets={card.sets}
                last={card.last}
                onLog={logSet}
                onEdit={setEditing}
                onRemove={
                  card.sets.length === 0
                    ? () => setPendingExercises((p) => p.filter((x) => x.exercise.id !== card.exercise.id))
                    : undefined
                }
              />
            </li>
          ))}
        </ul>
      )}

      <Button variant="outline" className="h-11" onClick={() => setPickerOpen(true)}>
        <Plus aria-hidden /> Add exercise
      </Button>

      {!finished && (
        <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 sm:bottom-4">
          <Button className="h-12 w-full text-base shadow-lg" onClick={() => setDetailsOpen(true)}>
            <Flag aria-hidden /> Finish workout
          </Button>
        </div>
      )}

      <Button
        variant="ghost"
        className="h-11 self-center text-muted-foreground hover:text-destructive"
        onClick={() => void removeWorkout()}
      >
        <Trash2 aria-hidden /> Delete workout
      </Button>

      <BottomSheet open={pickerOpen} onOpenChange={setPickerOpen} title="Add exercise">
        <ExercisePicker
          library={fullLibrary}
          defaultType={workout.type as WorkoutType}
          excludeIds={onCard}
          onPick={(x) => void pick(x)}
        />
      </BottomSheet>

      <BottomSheet
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        title={finished ? "Edit workout" : "Finish workout"}
      >
        <WorkoutDetailsForm
          workout={workout}
          timeZone={timeZone}
          hasWeight={hasWeight}
          mode={finished ? "edit" : "finish"}
          onDone={() => setDetailsOpen(false)}
        />
      </BottomSheet>

      <BottomSheet
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing ? `${editing.exercise.name} · set ${editing.set_no}` : "Edit set"}
      >
        {editing && (
          <EditSetForm
            set={editing}
            onSave={(values) => {
              setEditing(null);
              saveSet(editing, values);
            }}
            onDelete={() => {
              setEditing(null);
              removeSet(editing);
            }}
          />
        )}
      </BottomSheet>
    </div>
  );
}

function WorkoutSummary({ workout, hasWeight, onEdit }: { workout: Workout; hasWeight: boolean; onEdit: () => void }) {
  const minutes = workoutMinutes(workout.started_at, workout.ended_at);
  const kcal = workoutKcal(workout);
  return (
    <Card className="gap-2" role="region" aria-label="Workout summary">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle className="text-base">Summary</CardTitle>
        <Button variant="ghost" className="h-11 px-3" onClick={onEdit}>
          <Pencil aria-hidden /> Edit
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-muted px-2 py-2">
            <dt className="text-xs text-muted-foreground">Duration</dt>
            <dd className="font-semibold tabular-nums">{minutes != null ? `${minutes} min` : "—"}</dd>
          </div>
          <div className="rounded-lg bg-muted px-2 py-2">
            <dt className="text-xs text-muted-foreground">RPE</dt>
            <dd className="font-semibold tabular-nums">{workout.rpe ?? "—"}</dd>
          </div>
          <div className="rounded-lg bg-muted px-2 py-2">
            <dt className="text-xs text-muted-foreground">{kcal?.source === "watch" ? "kcal (watch)" : "kcal"}</dt>
            <dd className="font-semibold tabular-nums">{kcal ? kcal.kcal : "—"}</dd>
          </div>
        </dl>
        {workout.kcal_estimate != null ? (
          <p className="text-sm text-muted-foreground" data-testid="kcal-estimate">
            ~{workout.kcal_estimate} kcal burned (estimate)
            {workout.kcal_override != null && ` · ${workout.kcal_override} kcal from your watch is used`}
          </p>
        ) : (
          !hasWeight && (
            <p className="text-sm text-muted-foreground">
              No kcal estimate without a body weight.{" "}
              <Link href="/settings/profile" className="font-medium text-foreground underline underline-offset-4">
                Set your weight in Settings
              </Link>
              .
            </p>
          )
        )}
        {workout.notes && <p className="text-sm break-words whitespace-pre-wrap">{workout.notes}</p>}
      </CardContent>
    </Card>
  );
}

function ExerciseCard({
  exercise,
  sets,
  last,
  onLog,
  onEdit,
  onRemove,
}: {
  exercise: SetExercise;
  sets: UiSet[];
  last: SetValues | null;
  onLog: (exercise: SetExercise, values: SetValues, setNo: number) => void;
  onEdit: (set: UiSet) => void;
  onRemove?: () => void;
}) {
  const kind = setKind(exercise.type);
  const id = useId();
  const previous = sets.at(-1) ?? null;
  const [draft, setDraft] = useState<SetDraft>(() => toDraft(nextSetPrefill(kind, previous, last)));
  const [error, setError] = useState<string | null>(null);

  function log() {
    const values = fromDraft(kind, draft);
    const problem = validate(values);
    if (problem) return setError(problem);
    setError(null);
    onLog(exercise, values, (previous?.set_no ?? 0) + 1);
    // Next set starts from this one (RPE is per set).
    setDraft(toDraft(nextSetPrefill(kind, values, null)));
  }

  return (
    <Card className="gap-3" role="region" aria-label={exercise.name}>
      <CardHeader className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="truncate text-base">{exercise.name}</CardTitle>
          {exercise.muscle_group && <p className="truncate text-sm text-muted-foreground">{exercise.muscle_group}</p>}
        </div>
        {onRemove && (
          <Button variant="ghost" className="size-11 shrink-0" aria-label="Remove exercise" onClick={onRemove}>
            <X aria-hidden />
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {sets.length > 0 && (
          <ol className="flex flex-col gap-1" aria-label={`Sets of ${exercise.name}`}>
            {sets.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={s.temp}
                  onClick={() => onEdit(s)}
                  aria-label={`Edit set ${s.set_no}: ${describeSet(kind, s)}`}
                  className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium tabular-nums">
                    {s.set_no}
                  </span>
                  <span className="min-w-0 flex-1 truncate tabular-nums" data-testid="set-summary">
                    {describeSet(kind, s)}
                  </span>
                  <Pencil className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ol>
        )}
        <SetFields idPrefix={id} kind={kind} draft={draft} onChange={setDraft} />
        <div className="flex items-end gap-2">
          {kind === "strength" && (
            <div className="w-28 shrink-0">
              <RpeField id={`${id}-rpe`} value={draft.rpe} onChange={(rpe) => setDraft({ ...draft, rpe })} />
            </div>
          )}
          <Button className="h-11 flex-1" onClick={log}>
            <Plus aria-hidden /> Add set
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {sets.length === 0 && last && (
          <p className="text-xs text-muted-foreground">Pre-filled from last time: {describeSet(kind, last)}</p>
        )}
      </CardContent>
    </Card>
  );
}

function EditSetForm({
  set,
  onSave,
  onDelete,
}: {
  set: UiSet;
  onSave: (values: SetValues) => void;
  onDelete: () => void;
}) {
  const kind: SetKind = setKind(set.exercise.type);
  const id = useId();
  const [draft, setDraft] = useState<SetDraft>(() => toDraft(set));
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        const values = fromDraft(kind, draft);
        const problem = validate(values);
        if (problem) return setError(problem);
        onSave(values);
      }}
    >
      <SetFields idPrefix={id} kind={kind} draft={draft} onChange={setDraft} />
      {kind === "strength" && (
        <RpeField id={`${id}-rpe`} value={draft.rpe} onChange={(rpe) => setDraft({ ...draft, rpe })} />
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-11 text-destructive" onClick={onDelete}>
          <Trash2 aria-hidden /> Delete set
        </Button>
        <Button type="submit" className="h-11">
          Save
        </Button>
      </div>
    </form>
  );
}
