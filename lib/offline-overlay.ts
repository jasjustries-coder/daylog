import type { DaySettings } from "./day";
import { habitDoneFor, type HabitTarget } from "./habits";
import { perServing, scaleNutrition, type Nutrition } from "./meals";
import { inOrder, opDate, type QueuedOp } from "./offline-queue";
import { applyWater } from "./water";

/**
 * Pending-change overlays (offline queue, FR-MOB-7). Pure folds of the queued ops over the server data a
 * component got, so a change made offline keeps showing (marked pending) instead of rolling back when its
 * optimistic transition ends. Each op kind's `args` are the server action's arguments.
 */
export type PendingOp = Pick<QueuedOp, "id" | "kind" | "args" | "at" | "seq">;

/** Where a Today component sits: the day row it shows, its date, and the owner's day settings. */
export type DayScope = { dayId: string; date?: string; settings?: DaySettings };

const ordered = (ops: readonly PendingOp[]) => inOrder(ops as QueuedOp[]) as PendingOp[];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A "today" op (resolved by time on the server) belongs to this scope when it was made on the scope's date. */
function onScopeDate(op: PendingOp, scope: DayScope): boolean {
  if (!scope.date || !scope.settings) return false;
  return opDate(op, scope.settings) === scope.date;
}

/** Ops whose first argument is the id of the row they change. */
const ROW_EDITS = new Set(["task.status", "timer.start", "set.update", "item.update", "item.scale"]);

/** Ids of rows with a change waiting: rows created by queued ops (a create uses its op id) and rows they edit. */
export function pendingIds(ops: readonly PendingOp[]): Set<string> {
  const ids = new Set<string>();
  for (const op of ops) {
    ids.add(op.id);
    if (ROW_EDITS.has(op.kind) && typeof op.args[0] === "string") ids.add(op.args[0]);
  }
  return ids;
}

// ---------------------------------------------------------------------------------------------- tasks

export type TaskLike = {
  id: string;
  day_id: string;
  title: string;
  status: string;
  skip_reason: string | null;
  completed_at: string | null;
};

/**
 * Tasks with queued adds (made on this scope's date), status changes and timer starts applied.
 * `makeTask` builds the row for an add from its input, op id and time.
 */
export function overlayTasks<T extends TaskLike>(
  tasks: readonly T[],
  ops: readonly PendingOp[],
  scope: DayScope,
  makeTask: (input: Record<string, unknown>, op: PendingOp, unplanned: boolean) => T,
): T[] {
  let out = [...tasks];
  for (const op of ordered(ops)) {
    if (op.kind === "task.add") {
      if (!onScopeDate(op, scope) || out.some((t) => t.id === op.id)) continue;
      out.push(makeTask(obj(op.args[0]), op, op.args[1] !== false));
    } else if (op.kind === "task.status") {
      const [id, status, reason] = op.args;
      out = out.map((t) =>
        t.id === id
          ? {
              ...t,
              status: String(status),
              completed_at: status === "done" ? op.at : null,
              skip_reason: status === "skipped" ? (str(reason) ?? null) : null,
            }
          : t,
      );
    } else if (op.kind === "timer.start") {
      out = out.map((t) =>
        t.id === op.args[0] ? { ...t, status: "doing", completed_at: null, skip_reason: null } : t,
      );
    }
  }
  return out;
}

/** The running task after queued timer starts/stops and done/skip changes. */
export function overlayRunning(runningTaskId: string | null, ops: readonly PendingOp[]): string | null {
  let running = runningTaskId;
  for (const op of ordered(ops)) {
    if (op.kind === "timer.start") running = str(op.args[0]) ?? running;
    else if (op.kind === "timer.stop") running = null;
    else if (op.kind === "task.status" && op.args[0] === running && (op.args[1] === "done" || op.args[1] === "skipped"))
      running = null;
  }
  return running;
}

// ---------------------------------------------------------------------------------------------- habits

export type HabitLike = { id: string; done: boolean; value: number | null; numeric: HabitTarget | null };

export function overlayHabits<H extends HabitLike>(
  habits: readonly H[],
  ops: readonly PendingOp[],
  dayId: string,
): H[] {
  let out = [...habits];
  for (const op of ordered(ops)) {
    const input = obj(op.args[0]);
    if (input.dayId !== dayId) continue;
    if (op.kind === "habit.toggle") {
      out = out.map((h) => (h.id === input.habitId ? { ...h, done: input.done === true } : h));
    } else if (op.kind === "habit.value") {
      const value = num(input.value) ?? null;
      out = out.map((h) => (h.id === input.habitId ? { ...h, value, done: habitDoneFor(h.numeric, value) } : h));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- water, mood, metrics, trackers

/** Water after queued taps on this day row, plus quick-add taps made on this scope's date. */
export function overlayWater(ml: number, ops: readonly PendingOp[], scope: DayScope): number {
  let total = ml;
  for (const op of ordered(ops)) {
    if (op.kind === "water.add" && op.args[0] === scope.dayId) total = applyWater(total, num(op.args[1]) ?? 0);
    else if (op.kind === "water.today" && onScopeDate(op, scope)) total = applyWater(total, num(op.args[0]) ?? 0);
  }
  return total;
}

export function overlayMoodEnergy<V extends { mood: number | null; energy: number | null }>(
  values: V,
  ops: readonly PendingOp[],
  dayId: string,
): V {
  let out = values;
  for (const op of ordered(ops)) {
    if (op.kind !== "mood" || op.args[0] !== dayId) continue;
    const patch = obj(op.args[1]);
    out = {
      ...out,
      ...("mood" in patch ? { mood: num(patch.mood) ?? null } : {}),
      ...("energy" in patch ? { energy: num(patch.energy) ?? null } : {}),
    };
  }
  return out;
}

const METRIC_KEYS = ["weight_kg", "sleep_hours", "sleep_quality", "steps"] as const;
type MetricsLike = Partial<Record<(typeof METRIC_KEYS)[number], number | null>>;

/** Metrics after a queued save (a save replaces all four fields). Null stays null when nothing is queued. */
export function overlayMetrics<M extends MetricsLike>(
  metrics: M | null,
  ops: readonly PendingOp[],
  dayId: string,
): M | null {
  let out = metrics;
  for (const op of ordered(ops)) {
    if (op.kind !== "metrics" || op.args[0] !== dayId) continue;
    const input = obj(op.args[1]);
    const next = { ...(out ?? {}) } as M;
    for (const key of METRIC_KEYS) (next as MetricsLike)[key] = num(input[key]) ?? null;
    out = next;
  }
  return out;
}

export function overlayTrackers<T extends { id: string; value: unknown }>(
  trackers: readonly T[],
  ops: readonly PendingOp[],
  dayId: string,
): T[] {
  let out = [...trackers];
  for (const op of ordered(ops)) {
    if (op.kind !== "tracker") continue;
    const input = obj(op.args[0]);
    if (input.dayId !== dayId) continue;
    out = out.map((t) => (t.id === input.trackerId ? { ...t, value: input.value ?? null } : t));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- sets

export type SetLike = { id: string; exercise_id: string; set_no: number };

/**
 * Sets of one workout with queued adds (numbered after the exercise's last set) and edits applied.
 * `makeSet` builds an added row from its values, exercise id, number and op id; null skips it (unknown exercise).
 */
export function overlaySets<S extends SetLike>(
  sets: readonly S[],
  ops: readonly PendingOp[],
  workoutId: string,
  makeSet: (values: Record<string, unknown>, exerciseId: string, setNo: number, op: PendingOp) => S | null,
): S[] {
  let out = [...sets];
  for (const op of ordered(ops)) {
    if (op.kind === "set.add") {
      const ref = obj(op.args[0]);
      const exerciseId = str(ref.exercise_id);
      if (ref.workout_id !== workoutId || !exerciseId || out.some((s) => s.id === op.id)) continue;
      const setNo = out.filter((s) => s.exercise_id === exerciseId).reduce((m, s) => Math.max(m, s.set_no), 0) + 1;
      const row = makeSet(obj(op.args[1]), exerciseId, setNo, op);
      if (row) out.push(row);
    } else if (op.kind === "set.update") {
      const values = obj(op.args[1]);
      out = out.map((s) => (s.id === op.args[0] ? { ...s, ...values } : s));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- meal items

export type ItemLike = Nutrition & { id: string; meal_id: string; name: string; quantity: number };

export function overlayMealItems<I extends ItemLike>(
  items: readonly I[],
  ops: readonly PendingOp[],
  mealId: string,
  makeItem: (input: Record<string, unknown>, op: PendingOp) => I,
): I[] {
  let out = [...items];
  for (const op of ordered(ops)) {
    if (op.kind === "item.add") {
      if (op.args[0] !== mealId || out.some((i) => i.id === op.id)) continue;
      out.push(makeItem(obj(op.args[1]), op));
    } else if (op.kind === "item.update") {
      const input = obj(op.args[1]);
      out = out.map((i) =>
        i.id === op.args[0]
          ? {
              ...i,
              name: str(input.name) ?? i.name,
              quantity: num(input.quantity) ?? i.quantity,
              kcal: num(input.kcal) ?? i.kcal,
              protein_g: num(input.protein_g) ?? i.protein_g,
              carbs_g: num(input.carbs_g) ?? null,
              fat_g: num(input.fat_g) ?? null,
            }
          : i,
      );
    } else if (op.kind === "item.scale") {
      const factor = num(op.args[1]);
      if (!factor) continue;
      out = out.map((i) =>
        i.id === op.args[0] ? { ...i, ...scaleNutrition(perServing(i), factor), quantity: factor } : i,
      );
    }
  }
  return out;
}

/** Meals created offline on this scope's date (not on the server yet). */
export function pendingMeals(ops: readonly PendingOp[], scope: DayScope): PendingOp[] {
  return ordered(ops).filter((op) => op.kind === "meal.create" && onScopeDate(op, scope));
}
