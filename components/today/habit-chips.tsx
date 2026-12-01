"use client";

import { startTransition, useMemo, useOptimistic, useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { setHabitValue, toggleHabit } from "@/components/offline/actions";
import { usePendingOps } from "@/components/offline/sync";
import { Field, NumberInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { formatHabitProgress, habitDoneFor } from "@/lib/habits";
import { overlayHabits } from "@/lib/offline-overlay";
import type { HabitCheck } from "@/lib/services/habit-logs";
import { cn } from "@/lib/utils";
import { FormSheet } from "./form-sheet";

type Change = { id: string; done: boolean; value?: number | null };

/**
 * Habit chips (FR-HAB-2). Yes/no habits toggle on tap; habits with a numeric target ("20 min") open a small
 * sheet to log the amount and count as done once it reaches the target. Changes show instantly and roll back
 * with a toast if the save fails.
 */
export function HabitChips({ dayId, habits }: { dayId: string; habits: HabitCheck[] }) {
  const ops = usePendingOps();
  const shown = useMemo(() => overlayHabits(habits, ops, dayId), [habits, ops, dayId]);
  const [optimistic, apply] = useOptimistic(shown, (state, change: Change) =>
    state.map((h) =>
      h.id === change.id ? { ...h, done: change.done, value: change.value === undefined ? h.value : change.value } : h,
    ),
  );
  const [logging, setLogging] = useState<HabitCheck | null>(null);
  const doneCount = optimistic.filter((h) => h.done).length;

  function toggle(habit: HabitCheck) {
    if (habit.numeric) {
      setLogging(habit);
      return;
    }
    const done = !habit.done;
    startTransition(async () => {
      apply({ id: habit.id, done });
      const result = await toggleHabit({ habitId: habit.id, dayId, done });
      if (!result.ok) toast.error(result.error);
    });
  }

  function logValue(habit: HabitCheck, value: number | null) {
    setLogging(null);
    startTransition(async () => {
      apply({ id: habit.id, done: habitDoneFor(habit.numeric, value), value });
      const result = await setHabitValue({ habitId: habit.id, dayId, value });
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {doneCount} of {optimistic.length} done
      </p>
      <ul className="flex flex-wrap gap-2">
        {optimistic.map((h) => (
          <li key={h.id} className="max-w-full">
            <button
              type="button"
              aria-pressed={h.done}
              aria-haspopup={h.numeric ? "dialog" : undefined}
              onClick={() => toggle(h)}
              title={h.target ?? undefined}
              className={cn(
                "flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
                "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98]",
                h.done
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:bg-muted",
              )}
            >
              {h.done && <Check className="size-4 shrink-0" aria-hidden />}
              <span className="truncate">{h.name}</span>
              {h.numeric && (
                <span className="shrink-0 text-xs font-normal tabular-nums opacity-80">
                  {formatHabitProgress(h.numeric, h.value)}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      <FormSheet
        open={!!logging}
        onOpenChange={(open) => !open && setLogging(null)}
        title={logging ? logging.name : "Habit"}
        description={logging?.target ? `Target: ${logging.target}` : undefined}
      >
        {logging?.numeric && <HabitValueForm habit={logging} onSave={(v) => logValue(logging, v)} />}
      </FormSheet>
    </div>
  );
}

function HabitValueForm({ habit, onSave }: { habit: HabitCheck; onSave: (value: number | null) => void }) {
  const [draft, setDraft] = useState(habit.value === null ? "" : String(habit.value));
  const [error, setError] = useState<string | undefined>();
  const target = habit.numeric!;
  const unit = target.unit ? ` ${target.unit}` : "";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const v = draft.trim().replace(",", ".");
        if (v === "") return onSave(null);
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) {
          setError("Enter 0 or more");
          return;
        }
        onSave(n);
      }}
    >
      <Field id="habit-value" label={`Amount${unit ? ` (${target.unit})` : ""}`} error={error}>
        <NumberInput
          id="habit-value"
          decimal
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoFocus
          enterKeyHint="done"
          placeholder={String(target.amount)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Button type="submit" className="h-11">
          Save
        </Button>
        <Button type="button" variant="secondary" className="h-11" onClick={() => onSave(target.amount)}>
          <Check aria-hidden /> Done ({target.amount}
          {unit})
        </Button>
      </div>
      {habit.value !== null && (
        <Button type="button" variant="ghost" className="h-11" onClick={() => onSave(null)}>
          Clear
        </Button>
      )}
    </form>
  );
}
