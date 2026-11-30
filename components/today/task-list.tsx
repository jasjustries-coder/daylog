import { ListTodo } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Tasks grouped by planned time. Placeholder until the tasks slice (FR-TASK-1–4, FR-PLAN-1/2). */
export function TaskList({ summary }: TodaySectionProps) {
  const planned = summary?.tasks_planned ?? 0;
  return (
    <Section title="Tasks" id="tasks">
      {planned === 0 ? (
        <EmptyState
          icon={ListTodo}
          title="No plan for today"
          description="Plan it in 2 minutes: add a few tasks with a time and a category."
          action={{ href: "/plan", label: "Plan today" }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {summary?.tasks_done ?? 0} of {planned} done
        </p>
      )}
    </Section>
  );
}
