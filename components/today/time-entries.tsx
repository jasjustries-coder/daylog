"use client";

import { startTransition, useOptimistic, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addTimeEntry, deleteTimeEntry, restoreTimeEntry, updateTimeEntry } from "@/components/offline/actions";
import { Field, NativeSelect, NumberInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import type { TimeEntry } from "@/lib/services/time-entries";
import { formatDuration, instantToHm, minutesBetween, normalizeHm } from "@/lib/time";

type TaskOption = { id: string; title: string };

/**
 * Time entries of a day (FR-TASK-4): list with edit and delete (5-second undo), plus a form to log time after
 * the fact in 24-hour time ("14:00–16:30"). With `taskId` the list and new entries belong to that task;
 * without it the form offers a task picker including "No task".
 */
export function TimeEntries({
  dayId,
  entries,
  tasks,
  taskId,
  timeZone,
  idPrefix,
}: {
  dayId: string;
  entries: TimeEntry[];
  tasks: TaskOption[];
  taskId?: string;
  timeZone: string;
  idPrefix: string;
}) {
  const visible = taskId ? entries.filter((e) => e.task_id === taskId) : entries;
  const [optimistic, removeOptimistic] = useOptimistic(visible, (state: TimeEntry[], id: string) =>
    state.filter((e) => e.id !== id),
  );
  const [editing, setEditing] = useState<TimeEntry | null>(null);
  const titleOf = (id: string | null) => (id ? (tasks.find((t) => t.id === id)?.title ?? "Task") : "No task");
  const total = optimistic.reduce((sum, e) => sum + (e.ended_at ? minutesBetween(e.started_at, e.ended_at) : 0), 0);

  function remove(entry: TimeEntry) {
    startTransition(async () => {
      removeOptimistic(entry.id);
      if (editing?.id === entry.id) setEditing(null);
      const result = await deleteTimeEntry(entry.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast("Time entry deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              const restored = await restoreTimeEntry(entry.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`${idPrefix}-time-title`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={`${idPrefix}-time-title`} className="font-medium">
          Time
        </h3>
        {total > 0 && <span className="text-sm text-muted-foreground tabular-nums">{formatDuration(total)}</span>}
      </div>
      {optimistic.length === 0 ? (
        <p className="text-sm text-muted-foreground">No time logged yet. Start the timer or add an entry below.</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Time entries">
          {optimistic.map((e) => (
            <li key={e.id} className="flex min-w-0 items-center gap-1 rounded-lg bg-muted/50 pl-3">
              <span className="min-w-0 flex-1 py-2 text-sm">
                <span className="font-medium tabular-nums">
                  {instantToHm(e.started_at, timeZone)}–{e.ended_at ? instantToHm(e.ended_at, timeZone) : "now"}
                </span>
                <span className="text-muted-foreground">
                  {" · "}
                  {e.ended_at ? formatDuration(minutesBetween(e.started_at, e.ended_at)) : "running"}
                </span>
                {!taskId && <span className="block truncate text-muted-foreground">{titleOf(e.task_id)}</span>}
              </span>
              {e.ended_at && (
                <Button
                  variant="ghost"
                  className="size-11"
                  aria-label={`Edit entry ${instantToHm(e.started_at, timeZone)}`}
                  onClick={() => setEditing(e)}
                >
                  <Pencil aria-hidden />
                </Button>
              )}
              <Button
                variant="ghost"
                className="size-11 text-muted-foreground hover:text-destructive"
                aria-label={`Delete entry ${instantToHm(e.started_at, timeZone)}`}
                onClick={() => remove(e)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <EntryForm
        key={editing?.id ?? "new"}
        dayId={dayId}
        entry={editing}
        tasks={tasks}
        taskId={taskId}
        timeZone={timeZone}
        idPrefix={idPrefix}
        onDone={() => setEditing(null)}
      />
    </section>
  );
}

function EntryForm({
  dayId,
  entry,
  tasks,
  taskId,
  timeZone,
  idPrefix,
  onDone,
}: {
  dayId: string;
  entry: TimeEntry | null;
  tasks: TaskOption[];
  taskId?: string;
  timeZone: string;
  idPrefix: string;
  onDone: () => void;
}) {
  const [start, setStart] = useState(entry ? instantToHm(entry.started_at, timeZone) : "");
  const [end, setEnd] = useState(entry?.ended_at ? instantToHm(entry.ended_at, timeZone) : "");
  const [entryTask, setEntryTask] = useState(entry ? (entry.task_id ?? "") : (taskId ?? ""));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const id = (name: string) => `${idPrefix}-entry-${name}`;

  async function submit() {
    const s = normalizeHm(start);
    const e = normalizeHm(end);
    const errs: Record<string, string> = {};
    if (!s) errs.start = "Use 24-hour time like 14:00";
    if (!e) errs.end = "Use 24-hour time like 16:30";
    setErrors(errs);
    if (!s || !e) return;
    setPending(true);
    try {
      const input = { start: s, end: e, task_id: entryTask || null };
      const result = entry ? await updateTimeEntry(entry.id, input) : await addTimeEntry(dayId, input);
      if (result.ok) {
        toast.success(entry ? "Time entry saved" : "Time logged");
        setStart("");
        setEnd("");
        onDone();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-dashed p-3"
      aria-label={entry ? "Edit time entry" : "Log time"}
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm font-medium">{entry ? "Edit entry" : "Log time manually"}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field id={id("start")} label="From" error={errors.start}>
          <NumberInput
            id={id("start")}
            value={start}
            onChange={(ev) => setStart(ev.target.value)}
            placeholder="14:00"
          />
        </Field>
        <Field id={id("end")} label="To" error={errors.end}>
          <NumberInput id={id("end")} value={end} onChange={(ev) => setEnd(ev.target.value)} placeholder="16:30" />
        </Field>
      </div>
      {!taskId && (
        <Field id={id("task")} label="Task">
          <NativeSelect id={id("task")} value={entryTask} onChange={(ev) => setEntryTask(ev.target.value)}>
            <option value="">No task</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" className="h-11 flex-1" disabled={pending}>
          {entry ? "Save entry" : "Add entry"}
        </Button>
        {entry && (
          <Button type="button" variant="ghost" className="h-11" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
