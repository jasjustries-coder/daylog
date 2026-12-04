"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ClipboardList, Dumbbell, HeartPulse, Trophy, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { startWorkout, startWorkoutFromTemplate } from "@/components/offline/actions";
import type { WorkoutType } from "@/lib/calories";
import type { Result } from "@/lib/services/result";
import { WORKOUT_TYPES } from "@/lib/schemas/settings";
import type { TemplateOption } from "@/lib/templates";
import { WORKOUT_TYPE_LABEL } from "@/lib/workouts";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<WorkoutType, LucideIcon> = {
  strength: Dumbbell,
  cardio: HeartPulse,
  sport: Trophy,
  mobility: Activity,
};

const TILE =
  "flex min-h-16 min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left ring-1 ring-foreground/10 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60";

/**
 * One tap per template (FR-GYM-5) or per type: creates the workout (started now) and opens it.
 * Templates pre-fill their exercises with the last-used weights and reps.
 */
export function WorkoutTypePicker({
  onStarted,
  className,
  templates = [],
}: {
  onStarted?: () => void;
  className?: string;
  templates?: TemplateOption[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  // Guards a second tap that lands before the disabled state renders (one workout per tap, never two).
  const busy = useRef(false);

  async function run(key: string, action: () => Promise<Result<{ id: string }>>) {
    if (busy.current) return;
    busy.current = true;
    setPending(key);
    const result = await action();
    if (!result.ok) {
      busy.current = false;
      setPending(null);
      toast.error(result.error);
      return;
    }
    onStarted?.();
    router.push(`/workout/${result.data.id}`);
  }

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {templates.length > 0 && (
        <section aria-labelledby="start-template-title" className="flex flex-col gap-2">
          <h2 id="start-template-title" className="text-sm font-medium text-muted-foreground">
            From a template
          </h2>
          <ul className="flex flex-col gap-2" aria-label="Templates">
            {templates.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  disabled={pending !== null}
                  onClick={() => void run(t.id, () => startWorkoutFromTemplate(t.id))}
                  className={cn(TILE, "w-full")}
                  aria-label={`Start ${t.name}`}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <ClipboardList className="size-5" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{pending === t.id ? "Starting…" : t.name}</span>
                    <span className="truncate text-sm text-muted-foreground">{t.summary}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="start-type-title" className="flex flex-col gap-2">
        <h2
          id="start-type-title"
          className={cn("text-sm font-medium text-muted-foreground", templates.length === 0 && "sr-only")}
        >
          {templates.length > 0 ? "Or an empty workout" : "Workout type"}
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {WORKOUT_TYPES.map((type) => {
            const Icon = TYPE_ICON[type];
            return (
              <button
                key={type}
                type="button"
                disabled={pending !== null}
                onClick={() => void run(type, () => startWorkout({ type }))}
                className={TILE}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="truncate font-medium">
                  {pending === type ? "Starting…" : WORKOUT_TYPE_LABEL[type]}
                </span>
              </button>
            );
          })}
        </div>
      </section>
      {templates.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Doing the same session often?{" "}
          <Link href="/settings/templates" className="font-medium text-foreground underline underline-offset-4">
            Make a template
          </Link>{" "}
          to start with your exercises and last weights filled in.
        </p>
      )}
    </div>
  );
}
