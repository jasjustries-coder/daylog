"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Dumbbell, HeartPulse, Trophy, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { startWorkout } from "@/app/(app)/workout/actions";
import type { WorkoutType } from "@/lib/calories";
import { WORKOUT_TYPES } from "@/lib/schemas/settings";
import { WORKOUT_TYPE_LABEL } from "@/lib/workouts";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<WorkoutType, LucideIcon> = {
  strength: Dumbbell,
  cardio: HeartPulse,
  sport: Trophy,
  mobility: Activity,
};

/** One tap per type: creates the workout (started now) and opens it. */
export function WorkoutTypePicker({ onStarted, className }: { onStarted?: () => void; className?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<WorkoutType | null>(null);

  async function start(type: WorkoutType) {
    setPending(type);
    const result = await startWorkout({ type });
    if (!result.ok) {
      setPending(null);
      toast.error(result.error);
      return;
    }
    onStarted?.();
    router.push(`/workout/${result.data.id}`);
  }

  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      {WORKOUT_TYPES.map((type) => {
        const Icon = TYPE_ICON[type];
        return (
          <button
            key={type}
            type="button"
            disabled={pending !== null}
            onClick={() => void start(type)}
            className="flex min-h-16 items-center gap-3 rounded-xl px-3 py-2 text-left ring-1 ring-foreground/10 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="font-medium">{pending === type ? "Starting…" : WORKOUT_TYPE_LABEL[type]}</span>
          </button>
        );
      })}
    </div>
  );
}
