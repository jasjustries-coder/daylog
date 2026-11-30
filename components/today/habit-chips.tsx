"use client";

import { startTransition, useOptimistic } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { toggleHabit } from "@/app/(app)/history/actions";
import type { HabitCheck } from "@/lib/services/habit-logs";
import { cn } from "@/lib/utils";

/** Toggle chips; the tap shows instantly and rolls back with a toast if the save fails. */
export function HabitChips({ dayId, habits }: { dayId: string; habits: HabitCheck[] }) {
  const [optimistic, setDone] = useOptimistic(habits, (state, change: { id: string; done: boolean }) =>
    state.map((h) => (h.id === change.id ? { ...h, done: change.done } : h)),
  );
  const doneCount = optimistic.filter((h) => h.done).length;

  function toggle(habit: HabitCheck) {
    const done = !habit.done;
    startTransition(async () => {
      setDone({ id: habit.id, done });
      const result = await toggleHabit({ habitId: habit.id, dayId, done });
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
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
