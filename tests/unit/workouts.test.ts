import { describe, expect, it } from "vitest";
import {
  DEFAULT_STRENGTH_REPS,
  EMPTY_SET,
  fromDraft,
  parseNumberInput,
  toDraft,
  describeSet,
  formatDuration,
  formatNumber,
  joinDuration,
  nextSetPrefill,
  setKind,
  splitDuration,
  stepValue,
  workoutKcal,
  workoutMinutes,
} from "@/lib/workouts";

describe("set drafts", () => {
  it("parses number inputs", () => {
    expect(parseNumberInput(" 62,5 ")).toBe(62.5);
    expect(parseNumberInput("")).toBeNull();
    expect(parseNumberInput("abc")).toBeNaN();
  });
  it("round-trips strength and cardio values", () => {
    const strength = { reps: 10, weight_kg: 62.5, rpe: 8 };
    expect(toDraft(strength)).toMatchObject({ reps: "10", weight: "62.5", rpe: "8", min: "", km: "" });
    expect(fromDraft("strength", toDraft(strength))).toEqual({ ...EMPTY_SET, ...strength });
    const cardio = { duration_s: 1505, distance_km: 5.25, avg_hr: 140 };
    expect(toDraft(cardio)).toMatchObject({ min: "25", sec: "05", km: "5.25", hr: "140", reps: "" });
    expect(fromDraft("cardio", toDraft(cardio))).toEqual({ ...EMPTY_SET, ...cardio });
  });
  it("drops fields of the other kind", () => {
    const draft = toDraft({ reps: 5, duration_s: 60 });
    expect(fromDraft("strength", draft).duration_s).toBeNull();
    expect(fromDraft("cardio", draft).reps).toBeNull();
  });
});

describe("setKind", () => {
  it("is strength only for strength exercises", () => {
    expect(setKind("strength")).toBe("strength");
    expect(setKind("cardio")).toBe("cardio");
    expect(setKind("sport")).toBe("cardio");
    expect(setKind("mobility")).toBe("cardio");
  });
});

describe("stepValue", () => {
  it("adds the step and rounds to 2 decimals", () => {
    expect(stepValue(60, 2.5)).toBe(62.5);
    expect(stepValue(0.1, 0.2)).toBe(0.3);
    expect(stepValue(10, 1)).toBe(11);
  });
  it("treats null as 0 and clamps at the minimum", () => {
    expect(stepValue(null, 2.5)).toBe(2.5);
    expect(stepValue(1, -2.5)).toBe(0);
    expect(stepValue(undefined, -1)).toBe(0);
    expect(stepValue(3, -5, 1)).toBe(1);
  });
});

describe("nextSetPrefill", () => {
  const prev = { reps: 8, weight_kg: 60, rpe: 9, duration_s: null, distance_km: null, avg_hr: null };
  const last = { reps: 12, weight_kg: 50, rpe: 7, duration_s: 600, distance_km: 2, avg_hr: 150 };

  it("prefers the previous set in this workout and drops RPE", () => {
    expect(nextSetPrefill("strength", prev, last)).toMatchObject({ reps: 8, weight_kg: 60, rpe: null });
  });
  it("falls back to the last time the exercise was logged", () => {
    expect(nextSetPrefill("strength", null, last)).toMatchObject({ reps: 12, weight_kg: 50, rpe: null });
    expect(nextSetPrefill("cardio", null, last)).toMatchObject({
      duration_s: 600,
      distance_km: 2,
      avg_hr: 150,
      reps: null,
    });
  });
  it("uses defaults when the exercise is new", () => {
    expect(nextSetPrefill("strength", null, null)).toMatchObject({ reps: DEFAULT_STRENGTH_REPS, weight_kg: null });
    expect(nextSetPrefill("cardio", undefined, undefined)).toMatchObject({ duration_s: null, distance_km: null });
  });
});

describe("durations", () => {
  it("formats m:ss and h:mm:ss", () => {
    expect(formatDuration(95)).toBe("1:35");
    expect(formatDuration(1500)).toBe("25:00");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBe("");
    expect(formatDuration(-1)).toBe("");
  });
  it("splits and joins min:sec fields", () => {
    expect(splitDuration(1505)).toEqual({ min: "25", sec: "05" });
    expect(splitDuration(null)).toEqual({ min: "", sec: "" });
    expect(joinDuration("25", "05")).toBe(1505);
    expect(joinDuration("", "45")).toBe(45);
    expect(joinDuration("3", "")).toBe(180);
    expect(joinDuration(" ", "")).toBeNull();
    expect(joinDuration("2.5", "0")).toBeNaN();
  });
});

describe("workoutMinutes", () => {
  it("is the rounded span in minutes", () => {
    expect(workoutMinutes("2026-11-30T06:00:00Z", "2026-11-30T06:45:20Z")).toBe(45);
    expect(workoutMinutes("2026-11-30T06:00:00Z", null)).toBeNull();
    expect(workoutMinutes("2026-11-30T07:00:00Z", "2026-11-30T06:00:00Z")).toBeNull();
  });
});

describe("workoutKcal", () => {
  it("prefers the watch override over the estimate", () => {
    expect(workoutKcal({ kcal_estimate: 300, kcal_override: 320 })).toEqual({ kcal: 320, source: "watch" });
    expect(workoutKcal({ kcal_estimate: 300, kcal_override: null })).toEqual({ kcal: 300, source: "estimate" });
    expect(workoutKcal({ kcal_estimate: null, kcal_override: 0 })).toEqual({ kcal: 0, source: "watch" });
    expect(workoutKcal({ kcal_estimate: null, kcal_override: null })).toBeNull();
  });
});

describe("describeSet", () => {
  it("summarises strength and cardio sets", () => {
    expect(describeSet("strength", { reps: 10, weight_kg: 62.5 })).toBe("10 × 62.5 kg");
    expect(describeSet("strength", { reps: 12, weight_kg: null, rpe: 8 })).toBe("12 reps · RPE 8");
    expect(describeSet("cardio", { duration_s: 1500, distance_km: 5, avg_hr: 140 })).toBe("25:00 · 5 km · 140 bpm");
    expect(describeSet("cardio", {})).toBe("—");
  });
  it("formats numbers without trailing noise", () => {
    expect(formatNumber(60)).toBe("60");
    expect(formatNumber(0.333)).toBe("0.33");
    expect(formatNumber(null)).toBe("");
  });
});
