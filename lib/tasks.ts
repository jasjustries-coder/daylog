/**
 * Task list helpers (FR-PLAN-1/2, FR-TASK-1). Pure: no server or browser APIs, safe on both sides.
 */

export type TaskStatus = "todo" | "doing" | "done" | "skipped";

export const TASK_STATUSES = ["todo", "doing", "done", "skipped"] as const satisfies readonly TaskStatus[];

/** The fields these helpers need; database rows satisfy it. */
export type TaskLike = {
  id: string;
  title: string;
  status: string;
  priority: number;
  planned_start: string | null;
  planned_end: string | null;
  est_minutes: number | null;
  category_id: string | null;
  carry_count: number;
  sort_order: number;
  created_at: string;
  deleted_at?: string | null;
};

function byCreated(a: TaskLike, b: TaskLike): number {
  return a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

/**
 * Today's list grouping (PRD §6): timed tasks in planned-start order, then untimed tasks by priority (P1 first).
 * Deleted tasks are dropped.
 */
export function groupTasks<T extends TaskLike>(tasks: readonly T[]): { timed: T[]; untimed: T[] } {
  const live = tasks.filter((t) => !t.deleted_at);
  const timed = live
    .filter((t) => t.planned_start)
    .sort((a, b) => a.planned_start!.localeCompare(b.planned_start!) || a.priority - b.priority || byCreated(a, b));
  const untimed = live.filter((t) => !t.planned_start).sort((a, b) => a.priority - b.priority || byCreated(a, b));
  return { timed, untimed };
}

/** Flat order used by lists that do not show group headings. */
export function sortTasks<T extends TaskLike>(tasks: readonly T[]): T[] {
  const { timed, untimed } = groupTasks(tasks);
  return [...timed, ...untimed];
}

export function isUnfinished(status: string): boolean {
  return status === "todo" || status === "doing";
}

/** Tap on a task: done ↔ todo; a skipped or doing task becomes done. */
export function toggledStatus(status: string): TaskStatus {
  return status === "done" ? "todo" : "done";
}

/**
 * Carry-over candidates (FR-PLAN-2): unfinished tasks of `from` that are not already carried into `into`.
 */
export function carryOverCandidates<T extends TaskLike>(
  from: readonly T[],
  into: readonly { carried_from_task_id: string | null; deleted_at?: string | null }[],
): T[] {
  const carried = new Set(
    into.filter((t) => !t.deleted_at && t.carried_from_task_id).map((t) => t.carried_from_task_id),
  );
  return sortTasks(from.filter((t) => isUnfinished(t.status) && !carried.has(t.id)));
}

/** The new task row for tomorrow when `task` is carried over: same plan, linked, carry count + 1. */
export function carriedCopy(task: TaskLike, dayId: string) {
  return {
    day_id: dayId,
    title: task.title,
    category_id: task.category_id,
    priority: task.priority,
    planned_start: task.planned_start,
    planned_end: task.planned_end,
    est_minutes: task.est_minutes,
    carried_from_task_id: task.id,
    carry_count: task.carry_count + 1,
    sort_order: task.sort_order,
  };
}

export const PRIORITY_LABEL: Record<number, string> = { 1: "P1", 2: "P2", 3: "P3" };
