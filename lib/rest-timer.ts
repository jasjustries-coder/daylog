/** Rest timer helpers (FR-GYM-6). Pure. */

export const REST_DEFAULT_S = 90;
export const REST_STEP_S = 15;
export const REST_MIN_S = 15;
export const REST_MAX_S = 600;
/** localStorage key; the rest length is remembered per device. */
export const REST_STORAGE_KEY = "daylog.rest-seconds";

export function clampRest(seconds: number): number {
  if (!Number.isFinite(seconds)) return REST_DEFAULT_S;
  return Math.min(REST_MAX_S, Math.max(REST_MIN_S, Math.round(seconds)));
}

/** Stored value → seconds; anything unreadable falls back to 90 s. */
export function parseStoredRest(value: string | null | undefined): number {
  if (value == null || value.trim() === "") return REST_DEFAULT_S;
  const n = Number(value);
  return Number.isFinite(n) ? clampRest(n) : REST_DEFAULT_S;
}

/** Whole seconds left until `endsAt` (ms), never negative; rounds up so 0 means done. */
export function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** 90 → "1:30", 5 → "0:05". */
export function formatRest(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * ±15 s on a running timer. `endsAt` and `now` are epoch ms, `duration` and `deltaS` seconds. Moves the end by
 * the delta (never before now) and returns the new remembered length (clamped to 15 s–10 min).
 */
export function adjustRest(
  state: { endsAt: number; duration: number },
  deltaS: number,
  now: number,
): { endsAt: number; duration: number } {
  return {
    endsAt: Math.max(now, state.endsAt + deltaS * 1000),
    duration: clampRest(state.duration + deltaS),
  };
}
