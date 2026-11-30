/** Workout logging helpers (FR-GYM-2/3/8). Pure; shared by the workout screen and services. */
import type { WorkoutType } from "./calories";

export type SetKind = "strength" | "cardio";

/** Values a set row can hold. Strength uses reps/weight/rpe; cardio uses duration/distance/heart rate. */
export type SetValues = {
  reps: number | null;
  weight_kg: number | null;
  rpe: number | null;
  duration_s: number | null;
  distance_km: number | null;
  avg_hr: number | null;
};

export const EMPTY_SET: SetValues = {
  reps: null,
  weight_kg: null,
  rpe: null,
  duration_s: null,
  distance_km: null,
  avg_hr: null,
};

/** Default draft when an exercise was never logged before. */
export const DEFAULT_STRENGTH_REPS = 10;

export const WORKOUT_TYPE_LABEL: Record<WorkoutType, string> = {
  strength: "Strength",
  cardio: "Cardio",
  sport: "Sport",
  mobility: "Mobility",
};

/** Strength exercises log reps × kg; every other type logs time, distance and heart rate. */
export function setKind(exerciseType: string): SetKind {
  return exerciseType === "strength" ? "strength" : "cardio";
}

/** `value + delta`, clamped to `min`, rounded to 2 decimals (so 2.5 kg steps never drift). Null counts as 0. */
export function stepValue(value: number | null | undefined, delta: number, min = 0): number {
  const next = (value ?? 0) + delta;
  return Math.max(min, Math.round(next * 100) / 100);
}

/**
 * Draft for the next set ("+ set"): the previous set of this exercise in this workout, else the last time the
 * exercise was logged, else defaults. RPE is per set and never carried over.
 */
export function nextSetPrefill(
  kind: SetKind,
  previousInWorkout: Partial<SetValues> | null | undefined,
  lastLogged: Partial<SetValues> | null | undefined,
): SetValues {
  const source = previousInWorkout ?? lastLogged;
  if (kind === "strength") {
    return {
      ...EMPTY_SET,
      reps: source?.reps ?? DEFAULT_STRENGTH_REPS,
      weight_kg: source?.weight_kg ?? null,
    };
  }
  return {
    ...EMPTY_SET,
    duration_s: source?.duration_s ?? null,
    distance_km: source?.distance_km ?? null,
    avg_hr: source?.avg_hr ?? null,
  };
}

/** 95 → "1:35", 3725 → "1:02:05". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Seconds → minute and second fields of the min:sec input. */
export function splitDuration(seconds: number | null | undefined): { min: string; sec: string } {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return { min: "", sec: "" };
  const s = Math.round(seconds);
  return { min: String(Math.floor(s / 60)), sec: String(s % 60).padStart(2, "0") };
}

/** Minute and second fields → seconds. Null when both are empty; NaN when either is not a whole number. */
export function joinDuration(min: string, sec: string): number | null {
  const m = min.trim();
  const s = sec.trim();
  if (m === "" && s === "") return null;
  if ((m !== "" && !/^\d+$/.test(m)) || (s !== "" && !/^\d+$/.test(s))) return Number.NaN;
  return Number(m || 0) * 60 + Number(s || 0);
}

/** Whole minutes between start and end; null when either is missing or the span is negative. */
export function workoutMinutes(
  startedAt: string | Date | null | undefined,
  endedAt: string | Date | null | undefined,
): number | null {
  if (!startedAt || !endedAt) return null;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 60_000);
}

/** Which kcal to show for a workout: the watch override when set, else the estimate. */
export function workoutKcal(w: {
  kcal_estimate: number | null;
  kcal_override: number | null;
}): { kcal: number; source: "watch" | "estimate" } | null {
  if (w.kcal_override != null) return { kcal: w.kcal_override, source: "watch" };
  if (w.kcal_estimate != null) return { kcal: w.kcal_estimate, source: "estimate" };
  return null;
}

/** 60 → "60", 62.5 → "62.5", 0.333 → "0.33". */
export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "";
  return String(Math.round(value * 100) / 100);
}

/** One-line summary of a set: "10 × 60 kg · RPE 8" or "25:00 · 5 km · 140 bpm". */
export function describeSet(kind: SetKind, v: Partial<SetValues>): string {
  if (kind === "strength") {
    const load = v.weight_kg != null && v.weight_kg > 0 ? `${v.reps ?? 0} × ${formatNumber(v.weight_kg)} kg` : null;
    const parts = [load ?? `${v.reps ?? 0} reps`];
    if (v.rpe != null) parts.push(`RPE ${formatNumber(v.rpe)}`);
    return parts.join(" · ");
  }
  const parts: string[] = [];
  if (v.duration_s != null) parts.push(formatDuration(v.duration_s));
  if (v.distance_km != null) parts.push(`${formatNumber(v.distance_km)} km`);
  if (v.avg_hr != null) parts.push(`${v.avg_hr} bpm`);
  if (v.rpe != null) parts.push(`RPE ${formatNumber(v.rpe)}`);
  return parts.join(" · ") || "—";
}

/** Form state of a set row: raw strings, so half-typed values ("62.") survive re-renders. */
export type SetDraft = { reps: string; weight: string; rpe: string; min: string; sec: string; km: string; hr: string };

/** "" → null, "62,5" → 62.5, "abc" → NaN (Zod then reports it). */
export function parseNumberInput(value: string): number | null {
  const v = value.trim().replace(",", ".");
  if (v === "") return null;
  return Number(v);
}

export function toDraft(v: Partial<SetValues>): SetDraft {
  const { min, sec } = splitDuration(v.duration_s);
  return {
    reps: formatNumber(v.reps),
    weight: formatNumber(v.weight_kg),
    rpe: formatNumber(v.rpe),
    min,
    sec,
    km: formatNumber(v.distance_km),
    hr: formatNumber(v.avg_hr),
  };
}

/** Draft → values for the set kind; fields of the other kind are null. */
export function fromDraft(kind: SetKind, d: SetDraft): SetValues {
  if (kind === "strength") {
    return {
      ...EMPTY_SET,
      reps: parseNumberInput(d.reps),
      weight_kg: parseNumberInput(d.weight),
      rpe: parseNumberInput(d.rpe),
    };
  }
  return {
    ...EMPTY_SET,
    duration_s: joinDuration(d.min, d.sec),
    distance_km: parseNumberInput(d.km),
    avg_hr: parseNumberInput(d.hr),
  };
}
