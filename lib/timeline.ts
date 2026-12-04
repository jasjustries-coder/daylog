/**
 * Time-block view of a planned day (FR-PLAN-5). Pure. Times are minutes since midnight on the day's clock;
 * a block never runs past midnight (24:00 is stored as 23:59, the latest `time` a task can hold).
 */

import { dbTimeToHm, formatHm, parseHm } from "@/lib/time";

export const SLOT_MINUTES = 30;
export const SNAP_MINUTES = 15;
export const MIN_BLOCK_MINUTES = 15;
export const DEFAULT_BLOCK_MINUTES = 30;
export const DAY_END = 24 * 60;
/** Visible range when nothing is scheduled outside it. */
export const DEFAULT_RANGE = { from: 6 * 60, to: 22 * 60 } as const;

export type TimedLike = {
  planned_start: string | null;
  planned_end: string | null;
  est_minutes: number | null;
};

export type Span = { start: number; end: number };
export type PlacedBlock<T> = Span & { item: T; lane: number; lanes: number };

/**
 * Where a task sits on the timeline, or null when it has no start time. Without an end the block lasts the
 * estimate, else 30 minutes; it is clipped at midnight and is always at least 15 minutes tall.
 */
export function blockSpan(task: TimedLike): Span | null {
  const startHm = dbTimeToHm(task.planned_start);
  const start = startHm ? parseHm(startHm) : null;
  if (start === null) return null;
  const endHm = dbTimeToHm(task.planned_end);
  const parsedEnd = endHm ? parseHm(endHm) : null;
  let end = parsedEnd !== null && parsedEnd > start ? parsedEnd : start + (task.est_minutes ?? DEFAULT_BLOCK_MINUTES);
  if (end === 23 * 60 + 59) end = DAY_END;
  end = Math.min(DAY_END, Math.max(end, start + MIN_BLOCK_MINUTES));
  return { start: Math.min(start, DAY_END - MIN_BLOCK_MINUTES), end };
}

/**
 * Side-by-side lanes for overlapping blocks. Blocks that overlap (directly or through a chain) form a group;
 * each takes the first free lane, and every block in a group shares the group's lane count.
 */
export function layoutBlocks<T>(items: readonly (Span & { item: T })[]): PlacedBlock<T>[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: PlacedBlock<T>[] = [];
  let group: PlacedBlock<T>[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;

  const closeGroup = () => {
    for (const b of group) b.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };

  for (const it of sorted) {
    if (it.start >= groupEnd) closeGroup();
    let lane = laneEnds.findIndex((end) => end <= it.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.end);
    } else {
      laneEnds[lane] = it.end;
    }
    const block: PlacedBlock<T> = { ...it, lane, lanes: 1 };
    group.push(block);
    placed.push(block);
    groupEnd = Math.max(groupEnd, it.end);
  }
  closeGroup();
  return placed;
}

/** The visible range: the default 06:00–22:00, widened to whole hours around every block. */
export function timelineRange(
  spans: readonly Span[],
  defaults: Span = { start: DEFAULT_RANGE.from, end: DEFAULT_RANGE.to },
): Span {
  let start = defaults.start;
  let end = defaults.end;
  for (const s of spans) {
    start = Math.min(start, Math.floor(s.start / 60) * 60);
    end = Math.max(end, Math.ceil(s.end / 60) * 60);
  }
  return { start: Math.max(0, start), end: Math.min(DAY_END, end) };
}

export function snap(minutes: number, step = SNAP_MINUTES): number {
  return Math.round(minutes / step) * step;
}

/** Moves a block by `delta` minutes (snapped), keeping its length and staying inside `bounds`. */
export function moveSpan(span: Span, delta: number, bounds: Span = { start: 0, end: DAY_END }): Span {
  const length = span.end - span.start;
  const start = Math.min(Math.max(snap(span.start + delta), bounds.start), bounds.end - length);
  return { start, end: start + length };
}

/** Changes a block's end by `delta` minutes (snapped), at least 15 minutes long and not past `maxEnd`. */
export function resizeSpan(span: Span, delta: number, maxEnd = DAY_END): Span {
  const end = Math.min(Math.max(snap(span.end + delta), span.start + MIN_BLOCK_MINUTES), maxEnd);
  return { start: span.start, end };
}

/** Minutes → the "HH:MM" a task stores: midnight at the end of the day becomes 23:59. */
export function toTaskTime(minutes: number): string {
  return minutes >= DAY_END ? "23:59" : formatHm(minutes);
}

/** Minutes → label; the end of the day reads 24:00. */
export function timelineLabel(minutes: number): string {
  return minutes >= DAY_END ? "24:00" : formatHm(minutes);
}

/** Where a new task goes when nothing is planned yet. */
export const FIRST_SLOT_START = 9 * 60;

/** Default times for a new task: "HH:MM" start and end plus the estimate in minutes. */
export type SlotDefaults = { start: string; end: string; est: number };

/** A slot as the add-task form's defaults; an end at midnight is stored as 23:59. */
export function slotDefaults(span: Span): SlotDefaults {
  return { start: formatHm(span.start), end: toTaskTime(span.end), est: span.end - span.start };
}

/**
 * The next free 30-minute slot of a plan: starts at the latest planned end rounded up to the half hour
 * (09:00 when nothing has a time) and is capped to the last slot before midnight (23:30–24:00).
 */
export function nextFreeSlot(tasks: readonly TimedLike[], length = SLOT_MINUTES): Span {
  let latest: number | null = null;
  for (const t of tasks) {
    const span = blockSpan(t);
    if (span && (latest === null || span.end > latest)) latest = span.end;
  }
  const from = latest === null ? FIRST_SLOT_START : Math.ceil(latest / SLOT_MINUTES) * SLOT_MINUTES;
  const start = Math.min(from, DAY_END - length);
  return { start, end: start + length };
}

/**
 * The end a start time implies: start plus the estimate (30 minutes without one), never past midnight.
 * Null when the start is empty or not a valid 24-hour time.
 */
export function impliedEnd(startInput: string, estMinutes: number | null): string | null {
  const start = parseHm(startInput);
  if (start === null) return null;
  const length = estMinutes && estMinutes > 0 ? estMinutes : DEFAULT_BLOCK_MINUTES;
  return toTaskTime(Math.min(start + length, DAY_END));
}
