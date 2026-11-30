import { CircleCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Daily habit checks. Placeholder until the habits slice wires the toggles. */
export function HabitsRow({ summary }: TodaySectionProps) {
  const total = summary?.habits_total ?? 0;
  return (
    <Section title="Habits" id="habits">
      {total === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No habits yet"
          description="Add a habit like “Read 20 min” to check it off each day."
          action={{ href: "/settings/habits", label: "Add a habit" }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {summary?.habits_done ?? 0} of {total} done
        </p>
      )}
    </Section>
  );
}
