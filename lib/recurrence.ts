/**
 * Recurring task rules (FR-PLAN-6). Pure. `days_of_week` uses Postgres `dow`: 0 = Sunday … 6 = Saturday.
 * The UI shows weeks Monday first.
 */

import { isIsoDate } from "@/lib/day";

export const RECURRENCE_PATTERNS = ["daily", "weekdays", "weekly"] as const;
export type RecurrencePattern = (typeof RECURRENCE_PATTERNS)[number];

/** Monday-first week for pickers. */
export const WEEKDAYS: readonly { dow: number; short: string; long: string }[] = [
  { dow: 1, short: "Mon", long: "Monday" },
  { dow: 2, short: "Tue", long: "Tuesday" },
  { dow: 3, short: "Wed", long: "Wednesday" },
  { dow: 4, short: "Thu", long: "Thursday" },
  { dow: 5, short: "Fri", long: "Friday" },
  { dow: 6, short: "Sat", long: "Saturday" },
  { dow: 0, short: "Sun", long: "Sunday" },
];

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WORK_DAYS = [1, 2, 3, 4, 5];

/** Sorted, de-duplicated, valid weekday numbers. */
export function normalizeDays(days: readonly number[]): number[] {
  return [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
}

/** The stored weekday list for a pattern; `chosen` only matters for "weekly". */
export function daysForPattern(pattern: RecurrencePattern, chosen: readonly number[] = []): number[] {
  if (pattern === "daily") return [...ALL_DAYS];
  if (pattern === "weekdays") return [...WORK_DAYS];
  return normalizeDays(chosen);
}

/** How a stored weekday list reads back in the editor. */
export function patternFor(days: readonly number[]): RecurrencePattern {
  const d = normalizeDays(days);
  if (d.length === 7) return "daily";
  if (d.length === WORK_DAYS.length && d.every((x, i) => x === WORK_DAYS[i])) return "weekdays";
  return "weekly";
}

/** "Every day", "Weekdays", "Mon, Wed, Fri" (Monday first), or "Never" for an empty list. */
export function describeRecurrence(days: readonly number[]): string {
  const d = normalizeDays(days);
  if (d.length === 0) return "Never";
  const pattern = patternFor(d);
  if (pattern === "daily") return "Every day";
  if (pattern === "weekdays") return "Weekdays";
  return WEEKDAYS.filter((w) => d.includes(w.dow))
    .map((w) => w.short)
    .join(", ");
}

/** Weekday (`dow`) of a `YYYY-MM-DD` date. */
export function weekdayOf(date: string): number {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Whether a rule with these weekdays creates a task on `date`. */
export function ruleAppliesOn(days: readonly number[], date: string): boolean {
  return days.includes(weekdayOf(date));
}
