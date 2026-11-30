/**
 * Wall-clock time helpers for tasks and time entries (FR-PLAN-1, FR-TASK-3/4). Pure, `Intl` only.
 * Times are 24-hour `HH:MM`. A day's times before its start hour belong to the next calendar date:
 * with a 04:00 start, 01:30 on the day "2026-11-30" is 2026-12-01 01:30 local time.
 */

import { addDays, isIsoDate } from "@/lib/day";

/**
 * Lenient 24-hour input → minutes since midnight, or null. Accepts "14:00", "14.30", "9:05", "1400", "930", "9".
 * Phone numeric keypads have no colon, so digits only work too.
 */
export function parseHm(input: string): number | null {
  const v = input.trim();
  if (v === "") return null;
  let h: number;
  let m: number;
  const sep = /^(\d{1,2})[:.h](\d{2})$/.exec(v);
  if (sep) {
    h = Number(sep[1]);
    m = Number(sep[2]);
  } else if (/^\d{1,2}$/.test(v)) {
    h = Number(v);
    m = 0;
  } else if (/^\d{3,4}$/.test(v)) {
    h = Number(v.slice(0, -2));
    m = Number(v.slice(-2));
  } else {
    return null;
  }
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** Minutes since midnight → "HH:MM". */
export function formatHm(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Normalises free input to "HH:MM", or null when empty or invalid. */
export function normalizeHm(input: string): string | null {
  const m = parseHm(input);
  return m === null ? null : formatHm(m);
}

/** Postgres `time` ("14:00:00") → "14:00"; null stays null. */
export function dbTimeToHm(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.slice(0, 5);
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function offsetFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = offsetFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    offsetFormatters.set(timeZone, f);
  }
  return f;
}

/** Wall-clock parts of an instant in a time zone. */
function wallParts(instant: Date, timeZone: string) {
  const p = Object.fromEntries(
    offsetFormatter(timeZone)
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: (Number(p.hour) % 24) * 60 + Number(p.minute),
    seconds: Number(p.second),
  };
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (IST → +5:30). */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const w = wallParts(instant, timeZone);
  const [y, mo, d] = w.date.split("-").map(Number) as [number, number, number];
  const asUtc = Date.UTC(y, mo - 1, d, Math.floor(w.minutes / 60), w.minutes % 60, w.seconds);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant of local wall-clock `date` + `minutes` in `timeZone`. */
export function zonedTimeToInstant(date: string, minutes: number, timeZone: string): Date {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
  let offset = zoneOffsetMs(new Date(guess), timeZone);
  // Second pass settles the offset when the first guess sits across a DST change.
  offset = zoneOffsetMs(new Date(guess - offset), timeZone);
  return new Date(guess - offset);
}

/** The instant of `HH:MM` on a day, honouring the day start hour (times before it fall on the next date). */
export function dayTimeToInstant(day: string, minutes: number, timeZone: string, dayStartHour: number): Date {
  const date = minutes < dayStartHour * 60 ? addDays(day, 1) : day;
  return zonedTimeToInstant(date, minutes, timeZone);
}

/** "HH:MM" of an instant in a time zone. */
export function instantToHm(instant: string | Date, timeZone: string): string {
  return formatHm(wallParts(new Date(instant), timeZone).minutes);
}

/** Whole minutes between two instants (never negative). */
export function minutesBetween(start: string | Date, end: string | Date): number {
  return Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
}

/** 150 → "2h 30m", 45 → "45m", 120 → "2h". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

/** Evening (Close day is offered prominently): from 18:00 local until the next day starts. */
export function isEvening(now: Date, timeZone: string, dayStartHour: number): boolean {
  const hour = Math.floor(wallParts(now, timeZone).minutes / 60);
  return hour >= 18 || hour < dayStartHour;
}
