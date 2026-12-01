/**
 * Insights helpers (FR-ANL-2..4). Pure. The heavy lifting happens in the `get_insights` SQL function;
 * these only resolve the range from URL params and shape the returned numbers for display.
 */
import { addDays, isIsoDate } from "@/lib/day";

export const RANGE_PRESETS = ["7d", "30d", "90d", "1y"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export type RangeKind = RangePreset | "custom";

export const RANGE_LABELS: Record<RangeKind, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "1y": "1 year",
  custom: "Custom",
};

const PRESET_DAYS: Record<RangePreset, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 };

/** Longest custom range, so one request never aggregates more than about two years of days. */
export const MAX_RANGE_DAYS = 731;
export const DEFAULT_RANGE: RangePreset = "30d";

export type ResolvedRange = { kind: RangeKind; from: string; to: string };

/** Inclusive number of days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  const ms = new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * URL params → a valid inclusive date range ending no later than today.
 * `?range=7d|30d|90d|1y` (default 30d) or `?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD`.
 * Bad custom input falls back to the default preset; future dates are clamped to today; swapped dates are fixed.
 */
export function resolveRange(
  params: { range?: string | string[]; from?: string | string[]; to?: string | string[] },
  today: string,
): ResolvedRange {
  const range = first(params.range);
  if (range === "custom") {
    let from = first(params.from);
    let to = first(params.to);
    if (from && to && isIsoDate(from) && isIsoDate(to)) {
      if (from > to) [from, to] = [to, from];
      if (to > today) to = today;
      if (from > today) from = today;
      if (daysBetween(from, to) > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
      return { kind: "custom", from, to };
    }
  }
  const preset = (RANGE_PRESETS as readonly string[]).includes(range ?? "") ? (range as RangePreset) : DEFAULT_RANGE;
  return { kind: preset, from: addDays(today, -(PRESET_DAYS[preset] - 1)), to: today };
}

/** Query string for a range (used by the picker links). */
export function rangeHref(range: ResolvedRange | { kind: RangePreset }): string {
  if (range.kind === "custom" && "from" in range) return `/insights?range=custom&from=${range.from}&to=${range.to}`;
  return `/insights?range=${range.kind}`;
}

/**
 * Trailing moving average over a contiguous daily series: each point averages the non-null values in its
 * window (this day and the `window - 1` before it). Null when the window holds no values.
 */
export function movingAverage(values: readonly (number | null)[], window = 7): (number | null)[] {
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      const v = values[j];
      if (v !== null && v !== undefined && Number.isFinite(v)) {
        sum += v;
        n++;
      }
    }
    return n === 0 ? null : Math.round((sum / n) * 100) / 100;
  });
}

export type GymDay = { date: string; gymStatus: string | null; gymWent: boolean };

/**
 * Gym streaks over a contiguous daily series (oldest first). A day keeps the streak when the owner went to
 * the gym or took a planned rest day; a skipped or unlogged day breaks it. Rest days alone never start a
 * streak count: only gym days are counted. The last day (usually today) does not break the current streak
 * while it is still unlogged.
 */
export function gymStreaks(days: readonly GymDay[]): { current: number; longest: number } {
  let longest = 0;
  let run = 0;
  for (const d of days) {
    if (d.gymWent) {
      run++;
      longest = Math.max(longest, run);
    } else if (d.gymStatus !== "rest_day") {
      run = 0;
    }
  }

  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i]!;
    const pending = i === days.length - 1 && !d.gymWent && d.gymStatus === null;
    if (pending) continue;
    if (d.gymWent) current++;
    else if (d.gymStatus !== "rest_day") break;
  }
  return { current, longest };
}

export type FactorStat = {
  key: string;
  label: string;
  kind: string;
  withDays: number;
  withoutDays: number;
  scoreWith: number | null;
  scoreWithout: number | null;
  moodWith: number | null;
  moodWithout: number | null;
};

/** Minimum days on each side before a factor is shown (FR-ANL-4). */
export const MIN_FACTOR_DAYS = 5;

/**
 * Factors with at least `min` days on each side and at least one comparable average, sorted by the
 * size of the score difference (then mood difference), biggest first.
 */
export function usableFactors(factors: readonly FactorStat[], min = MIN_FACTOR_DAYS): FactorStat[] {
  const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  return factors
    .filter((f) => f.withDays >= min && f.withoutDays >= min)
    .filter((f) => diff(f.scoreWith, f.scoreWithout) !== null || diff(f.moodWith, f.moodWithout) !== null)
    .sort((a, b) => {
      const s = Math.abs(diff(b.scoreWith, b.scoreWithout) ?? 0) - Math.abs(diff(a.scoreWith, a.scoreWithout) ?? 0);
      if (s !== 0) return s;
      const m = Math.abs(diff(b.moodWith, b.moodWithout) ?? 0) - Math.abs(diff(a.moodWith, a.moodWithout) ?? 0);
      return m !== 0 ? m : a.label.localeCompare(b.label);
    });
}

/** Completion rate 0–100 (done ÷ all tasks on the day), null when the day had no tasks. */
export function completionRate(done: number, total: number): number | null {
  if (!total || total <= 0) return null;
  return Math.round((Math.min(done, total) / total) * 100);
}

/** Signed difference for display: "+12", "−3.5", "±0". */
export function formatDelta(a: number | null, b: number | null, digits = 0): string {
  if (a === null || b === null) return "–";
  const d = Number((a - b).toFixed(digits));
  if (d === 0) return "±0";
  return `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;
}

/** "3 Nov" style short date for axes and lists (UTC calendar date, no timezone shift). */
export function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "3 Nov 2026" for range labels. */
export function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Days in a series that carry any logged data at all. */
export function loggedDayCount(days: readonly { logged: boolean }[]): number {
  return days.filter((d) => d.logged).length;
}
