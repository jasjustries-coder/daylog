/**
 * History helpers (FR-HIST-1/2). Pure: month grids, score colour buckets and small formatters.
 * A "month" is `YYYY-MM`; dates are `YYYY-MM-DD` local dates (see lib/day.ts).
 */
import { addDays, isIsoDate } from "@/lib/day";

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isIsoMonth(value: string): boolean {
  return MONTH_RE.test(value);
}

/** `2026-11-30` → `2026-11`. */
export function monthOf(date: string): string {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return date.slice(0, 7);
}

/** Month arithmetic on `YYYY-MM` strings. */
export function addMonths(month: string, n: number): string {
  if (!isIsoMonth(month)) throw new RangeError(`Invalid month: ${month}`);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const mm = (index % 12) + 1;
  return `${String(year).padStart(4, "0")}-${String(mm).padStart(2, "0")}`;
}

/** Number of days in a month (handles leap years). */
export function daysInMonth(month: string): number {
  if (!isIsoMonth(month)) throw new RangeError(`Invalid month: ${month}`);
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** First and last date of a month, inclusive. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, "0")}` };
}

export type MonthCell = { date: string; inMonth: boolean };

/**
 * Calendar weeks for a month, Monday first. Leading and trailing cells from the neighbouring months
 * fill out the first and last week (marked `inMonth: false`), so every week has exactly 7 cells.
 */
export function buildMonthGrid(month: string): MonthCell[][] {
  const { from, to } = monthRange(month);
  // getUTCDay: 0 = Sunday … 6 = Saturday → Monday-first offset 0 … 6.
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const total = Math.ceil((lead + daysInMonth(month)) / 7) * 7;
  const start = addDays(from, -lead);
  const weeks: MonthCell[][] = [];
  for (let i = 0; i < total; i++) {
    const date = addDays(start, i);
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1]!.push({ date, inMonth: date >= from && date <= to });
  }
  return weeks;
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Score 0–100 → colour step 1–5 (0 = no data). Steps: 0–19, 20–39, 40–59, 60–79, 80–100. */
export type ScoreBucket = 0 | 1 | 2 | 3 | 4 | 5;

export function scoreBucket(score: number | null | undefined): ScoreBucket {
  if (score === null || score === undefined || Number.isNaN(score)) return 0;
  const clamped = Math.min(100, Math.max(0, score));
  return Math.min(5, Math.floor(clamped / 20) + 1) as ScoreBucket;
}

/** `2026-11` → `November 2026`. */
export function formatMonth(month: string): string {
  if (!isIsoMonth(month)) throw new RangeError(`Invalid month: ${month}`);
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** Minutes → `2 h 05 m`, `45 m`, `0 m`. */
export function formatMinutes(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(minutes ?? 0));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest} m`;
  return `${h} h ${String(rest).padStart(2, "0")} m`;
}

/** Seconds → `m:ss` or `h:mm:ss` (cardio durations). */
export function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Whether a date is viewable in History: a real date, not after today. */
export function classifyDate(date: string, today: string): "invalid" | "future" | "today" | "past" {
  if (!isIsoDate(date)) return "invalid";
  if (date > today) return "future";
  return date === today ? "today" : "past";
}
