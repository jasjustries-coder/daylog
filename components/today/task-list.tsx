import { getUserContext } from "@/lib/services/context";
import { listNotes } from "@/lib/services/journal";
import { categories } from "@/lib/services/libraries";
import { listTags, listTagsFor } from "@/lib/services/tags";
import { listTasks } from "@/lib/services/tasks";
import { getRunningTimer, listTimeEntries } from "@/lib/services/time-entries";
import { Section } from "./section";
import { TaskBoard } from "./task-board";
import type { TodaySectionProps } from "./types";

/** Tasks grouped by planned time with status, timer, time entries and notes (FR-TASK-1–4, FR-MOB-4). */
export async function TaskList({ day, profile }: TodaySectionProps) {
  const ctx = await getUserContext();
  const [tasks, cats, running, entries] = await Promise.all([
    listTasks(ctx, day.id),
    categories.list(ctx),
    getRunningTimer(ctx),
    listTimeEntries(ctx, day.id),
  ]);
  const taskIds = tasks.map((t) => t.id);
  const [notes, allTags, taskTags] = await Promise.all([
    listNotes(ctx, "task", taskIds),
    listTags(ctx),
    listTagsFor(ctx, "task", taskIds),
  ]);
  return (
    <Section title="Tasks" id="tasks">
      <TaskBoard
        dayId={day.id}
        tasks={tasks}
        categories={cats.map((c) => ({ id: c.id, name: c.name, color: c.color }))}
        runningTaskId={running?.taskId ?? null}
        entries={entries}
        notes={notes}
        allTags={allTags}
        taskTags={taskTags}
        timeZone={profile.timezone}
        date={day.date}
        dayStartHour={profile.day_start_hour}
      />
    </Section>
  );
}
