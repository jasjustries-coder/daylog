"use client";

import { startTransition, useEffect, useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarPlus, Check, Clock, ListTodo, Play, Plus, SkipForward, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addTodayTask,
  deleteTask,
  restoreTask,
  setTaskStatus,
  startTimer,
  stopTimer,
  updateTask,
} from "@/components/offline/actions";
import { EmptyState } from "@/components/empty-state";
import { usePendingOps } from "@/components/offline/sync";
import { PlanVsActualSummary } from "@/components/plan/plan-vs-actual";
import { TagInput } from "@/components/tags/tag-input";
import { Field, TextInput } from "@/components/settings/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { overlayRunning, overlayTasks, pendingIds, type PendingOp } from "@/lib/offline-overlay";
import { planVsActual } from "@/lib/plan-actual";
import type { Note } from "@/lib/services/journal";
import type { Tag } from "@/lib/services/tags";
import type { Task } from "@/lib/services/tasks";
import type { TimeEntry } from "@/lib/services/time-entries";
import { groupTasks, PRIORITY_LABEL, toggledStatus, type TaskStatus } from "@/lib/tasks";
import { dbTimeToHm, formatDuration, minutesBetween } from "@/lib/time";
import { cn } from "@/lib/utils";
import { FormSheet } from "./form-sheet";
import { NotesPanel } from "./notes-panel";
import { SwipeRow } from "./swipe-row";
import { TaskForm, type CategoryOption } from "./task-form";
import { TimeEntries } from "./time-entries";

type Change =
  | { type: "status"; id: string; status: TaskStatus; reason?: string | null }
  | { type: "remove"; id: string }
  | { type: "add"; task: Task };

/** The row a queued (offline) add shows until it syncs; the server fills in the rest. */
function pendingTask(input: Record<string, unknown>, op: PendingOp, dayId: string, unplanned: boolean): Task {
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    id: op.id,
    user_id: "",
    day_id: dayId,
    title: typeof input.title === "string" ? input.title : "",
    category_id: text(input.category_id),
    priority: typeof input.priority === "number" ? input.priority : 2,
    planned_start: text(input.planned_start),
    planned_end: text(input.planned_end),
    est_minutes: typeof input.est_minutes === "number" ? input.est_minutes : null,
    status: "todo",
    skip_reason: null,
    completed_at: null,
    is_unplanned: unplanned,
    carry_count: 0,
    carried_from_task_id: null,
    recurring_rule_id: null,
    sort_order: 0,
    created_at: op.at,
    updated_at: null,
    deleted_at: null,
  };
}

const STATUS_TEXT: Record<string, string> = { todo: "To do", doing: "Doing", done: "Done", skipped: "Skipped" };

/**
 * Today's task list (FR-TASK-1–4, FR-MOB-4): grouped by planned time, tap the circle to toggle done, swipe
 * right = done and left = skip (with buttons as fallback), one running timer, details with time and notes.
 */
export function TaskBoard({
  dayId,
  tasks,
  categories,
  runningTaskId,
  entries,
  notes,
  allTags = [],
  taskTags = {},
  timeZone,
  date,
  dayStartHour,
}: {
  dayId: string;
  /** Today's date and day start hour: changes queued offline show on the day they were made. */
  date?: string;
  dayStartHour?: number;
  tasks: Task[];
  categories: CategoryOption[];
  runningTaskId: string | null;
  entries: TimeEntry[];
  notes: Note[];
  allTags?: Tag[];
  taskTags?: Record<string, Tag[]>;
  timeZone: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Changes queued offline stay visible (marked "Waiting to sync") until they reach the server.
  const ops = usePendingOps();
  const shown = useMemo(
    () =>
      overlayTasks(
        tasks,
        ops,
        {
          dayId,
          date,
          settings: dayStartHour === undefined ? undefined : { timezone: timeZone, day_start_hour: dayStartHour },
        },
        (input, op, unplanned) => pendingTask(input, op, dayId, unplanned),
      ),
    [tasks, ops, dayId, date, timeZone, dayStartHour],
  );
  const waiting = useMemo(() => pendingIds(ops), [ops]);
  const [optimistic, apply] = useOptimistic(shown, (state: Task[], change: Change) => {
    if (change.type === "remove") return state.filter((t) => t.id !== change.id);
    if (change.type === "add") return [...state, change.task];
    return state.map((t) =>
      t.id === change.id
        ? { ...t, status: change.status, skip_reason: change.status === "skipped" ? (change.reason ?? null) : null }
        : t,
    );
  });
  const [running, setRunning] = useOptimistic(overlayRunning(runningTaskId, ops));
  const [addOpen, setAddOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [skipping, setSkipping] = useState<Task | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = optimistic.find((t) => t.id === detailId) ?? null;

  // Quick-add "Task" links to /?add=task: open the add sheet once, then drop the parameter.
  const addParam = searchParams.get("add") === "task";
  const [handledParam, setHandledParam] = useState(false);
  if (addParam !== handledParam) {
    setHandledParam(addParam);
    if (addParam) setAddOpen(true);
  }
  useEffect(() => {
    if (addParam) router.replace("/", { scroll: false });
  }, [addParam, router]);

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const tracked = new Map<string, number>();
  for (const e of entries) {
    if (e.task_id && e.ended_at)
      tracked.set(e.task_id, (tracked.get(e.task_id) ?? 0) + minutesBetween(e.started_at, e.ended_at));
  }
  const { timed, untimed } = groupTasks(optimistic);
  const taskOptions = optimistic.map((t) => ({ id: t.id, title: t.title }));

  function changeStatus(task: Task, status: TaskStatus, reason?: string | null) {
    startTransition(async () => {
      apply({ type: "status", id: task.id, status, reason });
      if (running === task.id && (status === "done" || status === "skipped")) setRunning(null);
      const result = await setTaskStatus(task.id, status, reason ?? null);
      if (!result.ok) toast.error(result.error);
      else if (status === "skipped") toast("Task skipped");
    });
  }

  function toggleTimer(task: Task) {
    const stopping = running === task.id;
    startTransition(async () => {
      setRunning(stopping ? null : task.id);
      if (!stopping && task.status !== "doing") apply({ type: "status", id: task.id, status: "doing" });
      const result = stopping ? await stopTimer() : await startTimer(task.id);
      if (!result.ok) toast.error(result.error);
    });
  }

  function remove(task: Task) {
    setDetailId(null);
    startTransition(async () => {
      apply({ type: "remove", id: task.id });
      const result = await deleteTask(task.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast("Task deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              apply({ type: "add", task });
              const restored = await restoreTask(task.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  function row(t: Task) {
    const done = t.status === "done";
    const finished = done || t.status === "skipped";
    const isRunning = running === t.id;
    const category = t.category_id ? categoryById.get(t.category_id) : undefined;
    const start = dbTimeToHm(t.planned_start);
    const end = dbTimeToHm(t.planned_end);
    const minutes = tracked.get(t.id) ?? 0;
    return (
      <li key={t.id} data-task-id={t.id} data-status={t.status}>
        <SwipeRow
          onSwipeRight={() => {
            if (!done) changeStatus(t, "done");
          }}
          onSwipeLeft={() => {
            if (t.status !== "skipped") setSkipping(t);
          }}
        >
          <div
            className={cn(
              "flex min-h-14 items-center gap-1 rounded-xl pr-1 ring-1 ring-foreground/10",
              isRunning && "ring-2 ring-primary/60",
            )}
          >
            <button
              type="button"
              onClick={() => changeStatus(t, toggledStatus(t.status))}
              aria-label={done ? `Mark ${t.title} as not done` : `Mark ${t.title} as done`}
              aria-pressed={done}
              className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full border-2",
                  done ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50",
                )}
              >
                {done && <Check className="size-4" aria-hidden />}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDetailId(t.id)}
              aria-label={`Open ${t.title}`}
              aria-describedby={`task-meta-${t.id}`}
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span
                className={cn(
                  "w-full truncate font-medium",
                  finished && "text-muted-foreground",
                  done && "line-through",
                )}
              >
                {t.title}
              </span>
              <span
                id={`task-meta-${t.id}`}
                className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
              >
                {start && (
                  <span className="tabular-nums">
                    {start}
                    {end ? `–${end}` : ""}
                  </span>
                )}
                {category && (
                  <span className="flex min-w-0 items-center gap-1">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: category.color ?? "#64748b" }}
                      aria-hidden
                    />
                    <span className="max-w-24 truncate">{category.name}</span>
                  </span>
                )}
                <span className="font-medium">{PRIORITY_LABEL[t.priority] ?? `P${t.priority}`}</span>
                {t.status === "doing" && <span className="text-primary">Doing</span>}
                {t.status === "skipped" && (
                  <span className="max-w-40 truncate">Skipped{t.skip_reason ? `: ${t.skip_reason}` : ""}</span>
                )}
                {t.carry_count > 0 && <span>Carried ×{t.carry_count}</span>}
                {t.is_unplanned && <span>Unplanned</span>}
                {waiting.has(t.id) && (
                  <span className="text-primary" data-testid="waiting-to-sync">
                    Waiting to sync
                  </span>
                )}
                {minutes > 0 && <span className="tabular-nums">{formatDuration(minutes)}</span>}
                {(taskTags[t.id] ?? []).map((tag) => (
                  <span key={tag.id} className="max-w-24 truncate">
                    #{tag.name}
                  </span>
                ))}
              </span>
            </button>
            {!finished && (
              <Button
                variant="ghost"
                className={cn("size-11", isRunning && "text-primary")}
                aria-label={isRunning ? `Stop timer for ${t.title}` : `Start timer for ${t.title}`}
                onClick={() => toggleTimer(t)}
              >
                {isRunning ? <Square className="fill-current" aria-hidden /> : <Play aria-hidden />}
              </Button>
            )}
            {!finished && (
              <Button
                variant="ghost"
                className="size-11 text-muted-foreground"
                aria-label={`Skip ${t.title}`}
                onClick={() => setSkipping(t)}
              >
                <SkipForward aria-hidden />
              </Button>
            )}
          </div>
        </SwipeRow>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {optimistic.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title="No plan for today"
          description="Add a task now, or plan tomorrow tonight in 2 minutes."
          className="py-3"
        />
      ) : (
        <>
          {timed.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {untimed.length > 0 && <p className="text-xs font-medium text-muted-foreground">Scheduled</p>}
              <ul className="flex flex-col gap-2" aria-label="Scheduled tasks">
                {timed.map(row)}
              </ul>
            </div>
          )}
          {untimed.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {timed.length > 0 && <p className="text-xs font-medium text-muted-foreground">Anytime</p>}
              <ul className="flex flex-col gap-2" aria-label="Anytime tasks">
                {untimed.map(row)}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Swipe right for done, left to skip.</p>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-11" onClick={() => setAddOpen(true)}>
          <Plus aria-hidden /> Add task
        </Button>
        <Button variant="outline" className="h-11" onClick={() => setLogOpen(true)}>
          <Clock aria-hidden /> Log time
        </Button>
        <Link href="/plan" className={cn(buttonVariants({ variant: "ghost" }), "col-span-2 h-11")}>
          <CalendarPlus aria-hidden /> Plan tomorrow
        </Link>
      </div>

      <FormSheet open={addOpen} onOpenChange={setAddOpen} title="Add a task for today">
        <TaskForm
          idPrefix="today-add"
          categories={categories}
          submitLabel="Add task"
          showUnplanned
          onSubmit={(input, unplanned) => addTodayTask(input, unplanned)}
          onSaved={() => {
            setAddOpen(false);
            toast.success("Task added");
          }}
        />
      </FormSheet>

      <FormSheet
        open={!!skipping}
        onOpenChange={(open) => !open && setSkipping(null)}
        title={skipping ? `Skip “${skipping.title}”?` : "Skip task"}
        description="A short reason helps spot patterns later. It is optional."
      >
        {skipping && (
          <SkipForm
            onSkip={(reason) => {
              changeStatus(skipping, "skipped", reason);
              setSkipping(null);
            }}
          />
        )}
      </FormSheet>

      <FormSheet open={logOpen} onOpenChange={setLogOpen} title="Time log" description="Everything tracked today.">
        <TimeEntries dayId={dayId} entries={entries} tasks={taskOptions} timeZone={timeZone} idPrefix="day-log" />
      </FormSheet>

      <FormSheet
        open={!!detail}
        onOpenChange={(open) => !open && setDetailId(null)}
        title={detail?.title ?? "Task"}
        description={
          detail
            ? `${STATUS_TEXT[detail.status] ?? detail.status}${detail.skip_reason ? ` · ${detail.skip_reason}` : ""}`
            : undefined
        }
      >
        {detail && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Button
                variant={detail.status === "done" ? "secondary" : "default"}
                className="h-11"
                onClick={() => changeStatus(detail, toggledStatus(detail.status))}
              >
                <Check aria-hidden /> {detail.status === "done" ? "Undo" : "Done"}
              </Button>
              <Button
                variant="outline"
                className="h-11"
                disabled={detail.status === "skipped"}
                onClick={() => {
                  setDetailId(null);
                  setSkipping(detail);
                }}
              >
                <SkipForward aria-hidden /> Skip
              </Button>
              <Button
                variant="outline"
                className="h-11"
                disabled={detail.status === "done" || detail.status === "skipped"}
                onClick={() => toggleTimer(detail)}
              >
                {running === detail.id ? <Square aria-hidden /> : <Play aria-hidden />}
                {running === detail.id ? "Stop" : "Timer"}
              </Button>
            </div>
            <PlanVsActualSummary value={planVsActual(detail, entries, timeZone)} />
            <TimeEntries
              dayId={detail.day_id}
              entries={entries}
              tasks={taskOptions}
              taskId={detail.id}
              timeZone={timeZone}
              idPrefix="task-detail"
            />
            <TagInput
              key={`tags-${detail.id}`}
              entityType="task"
              entityId={detail.id}
              tags={taskTags[detail.id] ?? []}
              allTags={allTags}
            />
            <NotesPanel entityType="task" entityId={detail.id} notes={notes} idPrefix="task-detail" />
            <details className="group rounded-xl border p-3">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium">Edit task</summary>
              <div className="pt-3">
                <TaskForm
                  key={detail.id}
                  idPrefix="task-edit"
                  categories={categories}
                  initial={detail}
                  submitLabel="Save changes"
                  onSubmit={(input) => updateTask(detail.id, input)}
                  onSaved={() => toast.success("Task saved")}
                />
              </div>
            </details>
            <Button
              variant="ghost"
              className="h-11 self-start text-destructive hover:text-destructive"
              onClick={() => remove(detail)}
            >
              <Trash2 aria-hidden /> Delete task
            </Button>
          </>
        )}
      </FormSheet>
    </div>
  );
}

function SkipForm({ onSkip }: { onSkip: (reason: string | null) => void }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSkip(reason.trim() || null);
      }}
    >
      <Field id="skip-reason" label="Reason (optional)">
        <TextInput
          id="skip-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={120}
          placeholder="e.g. too tired, meeting overran"
          autoFocus
          enterKeyHint="done"
        />
      </Field>
      <Button type="submit" className="h-11">
        Skip task
      </Button>
    </form>
  );
}
