/**
 * Day model helpers (FR-DAY-1/2/3). Pure, `Intl` only.
 * A "date" is the owner's local calendar date after the day-start rollover, as `YYYY-MM-DD`.
 */

export type DayStatus = "planned" | "in_progress" | "closed";

export type DaySettings = { timezone: string; day_start_hour: number };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Wall-clock date and hour of `instant` in `timeZone`. */
export function wallClock(instant: Date, timeZone: string): { date: string; hour: number } {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24 };
}

/**
 * The day an instant belongs to. Before `dayStartHour` local time it still counts as the previous date:
 * 01:30 IST on the 15th with a 4 AM start belongs to the 14th.
 */
export function localDateFor(instant: Date, timeZone: string, dayStartHour: number): string {
  const { date, hour } = wallClock(instant, timeZone);
  return hour < dayStartHour ? addDays(date, -1) : date;
}

/** Calendar arithmetic on `YYYY-MM-DD` strings. */
export function addDays(date: string, n: number): string {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's date for the owner's profile settings. */
export function todayFor(profile: DaySettings, now: Date = new Date()): string {
  return localDateFor(now, profile.timezone, profile.day_start_hour);
}

/** 0 = Sunday … 6 = Saturday, matching Postgres `extract(dow …)` and `recurring_rules.days_of_week`. */
export function weekdayOf(date: string): number {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/**
 * FR-DAY-3: a day is `closed` once the owner pressed "Close day" or the next day started,
 * `in_progress` once anything was logged, otherwise `planned`.
 */
export function deriveDayStatus(input: {
  date: string;
  today: string;
  closedAt: string | null;
  hasActivity: boolean;
}): DayStatus {
  if (input.closedAt) return "closed";
  if (input.date < input.today) return "closed";
  if (input.hasActivity) return "in_progress";
  return "planned";
}
