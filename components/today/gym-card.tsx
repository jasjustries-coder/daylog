import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GymStatusControls } from "@/components/gym/gym-status";
import { PlannedWorkoutToday } from "@/components/plan/planned-today";
import { Badge } from "@/components/ui/badge";
import type { WorkoutType } from "@/lib/calories";
import type { GymStatus } from "@/lib/schemas/workouts";
import { getUserContext } from "@/lib/services/context";
import { listTemplates } from "@/lib/services/templates";
import { listWorkoutsForDay, type Workout } from "@/lib/services/workouts";
import { templateOption } from "@/lib/templates";
import { WORKOUT_TYPE_LABEL, workoutKcal, workoutMinutes } from "@/lib/workouts";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Gym attendance (FR-GYM-1), "Start workout" (from a template, FR-GYM-5) and today's workouts with duration and kcal (FR-GYM-2/8). */
export async function GymCard({ day, profile }: TodaySectionProps) {
  const ctx = await getUserContext();
  const [workouts, templates] = await Promise.all([listWorkoutsForDay(ctx, day.id), listTemplates(ctx)]);
  return (
    <Section title="Gym" id="gym">
      <div className="flex flex-col gap-3">
        <GymStatusControls
          dayId={day.id}
          status={(day.gym_status as GymStatus | null) ?? null}
          reason={day.gym_skip_reason}
          templates={templates.map(templateOption)}
        />
        <PlannedWorkoutToday dayId={day.id} />
        {workouts.length > 0 && (
          <ul className="flex flex-col gap-1" aria-label="Today's workouts">
            {workouts.map((w) => (
              <li key={w.id}>
                <WorkoutRow workout={w} timeZone={profile.timezone} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function WorkoutRow({ workout: w, timeZone }: { workout: Workout; timeZone: string }) {
  const minutes = workoutMinutes(w.started_at, w.ended_at);
  const kcal = workoutKcal(w);
  const time = w.started_at
    ? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
        new Date(w.started_at),
      )
    : null;
  return (
    <Link
      href={`/workout/${w.id}`}
      className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          {WORKOUT_TYPE_LABEL[w.type as WorkoutType] ?? w.type}
          {time && <span className="font-normal text-muted-foreground"> · {time}</span>}
        </span>
        <span className="truncate text-sm text-muted-foreground">
          {[
            minutes != null ? `${minutes} min` : null,
            kcal ? `${kcal.kcal} kcal ${kcal.source === "watch" ? "(watch)" : "(estimate)"}` : null,
          ]
            .filter(Boolean)
            .join(" · ") || (w.ended_at ? "No time logged" : "Logging sets…")}
        </span>
      </span>
      {!w.ended_at && <Badge variant="secondary">In progress</Badge>}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
