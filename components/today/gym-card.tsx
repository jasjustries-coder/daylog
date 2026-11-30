import { Dumbbell } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

const GYM_LABEL: Record<string, string> = { went: "Went to the gym", skipped: "Skipped", rest_day: "Rest day" };

/** Gym attendance and workout entry point. Placeholder until the gym slice (FR-GYM-1–4, FR-GYM-8). */
export function GymCard({ day, summary }: TodaySectionProps) {
  return (
    <Section title="Gym" id="gym">
      {day.gym_status ? (
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-medium">{GYM_LABEL[day.gym_status] ?? day.gym_status}</p>
          {(summary?.kcal_burned ?? 0) > 0 && (
            <p className="text-sm text-muted-foreground">~{summary?.kcal_burned} kcal (estimate)</p>
          )}
        </div>
      ) : (
        <EmptyState
          icon={Dumbbell}
          title="Gym not logged yet"
          description="Mark went, skipped or rest day, or start a workout."
        />
      )}
    </Section>
  );
}
