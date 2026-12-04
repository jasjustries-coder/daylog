/**
 * Plan vs actual for one task (FR-TASK-5). Pure. Planned minutes come from the planned start/end, else the
 * estimate; tracked minutes are finished time entries; the actual start is the earliest entry's start.
 */

import { dbTimeToHm, instantToHm, minutesBetween, parseHm } from "@/lib/time";

export type PlanTaskLike = {
  id: string;
  planned_start: string | null;
  planned_end: string | null;
  est_minutes: number | null;
};

export type EntryLike = { task_id: string | null; started_at: string; ended_at: string | null };

export type PlanVsActual = {
  plannedMinutes: number | null;
  trackedMinutes: number;
  plannedStart: string | null;
  actualStart: string | null;
  /** Actual minus planned start in minutes (positive = late), or null when either is missing. */
  startDelta: number | null;
  running: boolean;
};

/** Planned length: end − start when both are set, else the estimate, else null. */
export function plannedMinutes(task: Omit<PlanTaskLike, "id">): number | null {
  const s = parseHm(dbTimeToHm(task.planned_start) ?? "");
  const e = parseHm(dbTimeToHm(task.planned_end) ?? "");
  if (s !== null && e !== null && e > s) return (e === 23 * 60 + 59 ? 24 * 60 : e) - s;
  return task.est_minutes ?? null;
}

/** Signed difference of two clock times, wrapped into (−12 h, +12 h] so 23:50 → 00:10 is +20, not −1420. */
export function clockDelta(planned: number, actual: number): number {
  let d = (actual - planned) % 1440;
  if (d > 720) d -= 1440;
  if (d <= -720) d += 1440;
  return d;
}

export function planVsActual(task: PlanTaskLike, entries: readonly EntryLike[], timeZone: string): PlanVsActual {
  const own = entries.filter((e) => e.task_id === task.id);
  const tracked = own.reduce((sum, e) => sum + (e.ended_at ? minutesBetween(e.started_at, e.ended_at) : 0), 0);
  const first = own.reduce<EntryLike | null>((min, e) => (!min || e.started_at < min.started_at ? e : min), null);
  const plannedStart = dbTimeToHm(task.planned_start);
  const actualStart = first ? instantToHm(first.started_at, timeZone) : null;
  const ps = plannedStart ? parseHm(plannedStart) : null;
  const as = actualStart ? parseHm(actualStart) : null;
  return {
    plannedMinutes: plannedMinutes(task),
    trackedMinutes: tracked,
    plannedStart,
    actualStart,
    startDelta: ps !== null && as !== null ? clockDelta(ps, as) : null,
    running: own.some((e) => !e.ended_at),
  };
}

/** "On time" within 5 minutes, else "20m late" / "1h 5m early". */
export function formatStartDelta(delta: number): string {
  if (Math.abs(delta) <= 5) return "on time";
  const m = Math.abs(delta);
  const h = Math.floor(m / 60);
  const text = h === 0 ? `${m}m` : m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`;
  return `${text} ${delta > 0 ? "late" : "early"}`;
}
