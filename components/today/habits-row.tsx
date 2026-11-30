import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { getUserContext } from "@/lib/services/context";
import { listHabitChecks } from "@/lib/services/habit-logs";
import { HabitChips } from "./habit-chips";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Daily habit checks (FR-HAB-2): one toggle chip per active habit. */
export async function HabitsRow({ day }: TodaySectionProps) {
  const ctx = await getUserContext();
  const habits = await listHabitChecks(ctx, day.id);
  return (
    <Section
      title="Habits"
      id="habits"
      action={
        habits.length > 0 ? (
          <Link
            href="/settings/habits"
            className="flex min-h-11 items-center px-2 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            Manage
          </Link>
        ) : undefined
      }
    >
      {habits.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No habits yet"
          description="Add a habit like “Read 20 min” to check it off each day."
          action={{ href: "/settings/habits", label: "Add a habit" }}
        />
      ) : (
        <HabitChips dayId={day.id} habits={habits} />
      )}
    </Section>
  );
}
