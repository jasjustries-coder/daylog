import { describe, expect, it } from "vitest";
import { calorieAdherence, estimateKcal, MET_DEFAULTS, metForWorkout } from "@/lib/calories";

describe("estimateKcal", () => {
  it("is MET × kg × hours, rounded", () => {
    expect(
      estimateKcal({ met: 5, weightKg: 70, startedAt: "2026-11-30T06:00:00Z", endedAt: "2026-11-30T07:00:00Z" }),
    ).toBe(350);
    expect(
      estimateKcal({
        met: 7,
        weightKg: 72.5,
        startedAt: new Date("2026-11-30T06:00:00Z"),
        endedAt: new Date("2026-11-30T06:45:00Z"),
      }),
    ).toBe(381); // 7 × 72.5 × 0.75 = 380.6
  });

  it("is null when inputs are missing or the span is not positive", () => {
    const base = { met: 5, weightKg: 70, startedAt: "2026-11-30T06:00:00Z", endedAt: "2026-11-30T07:00:00Z" };
    expect(estimateKcal({ ...base, weightKg: null })).toBeNull();
    expect(estimateKcal({ ...base, met: 0 })).toBeNull();
    expect(estimateKcal({ ...base, endedAt: null })).toBeNull();
    expect(estimateKcal({ ...base, endedAt: base.startedAt })).toBeNull();
    expect(estimateKcal({ ...base, endedAt: "2026-11-30T05:00:00Z" })).toBeNull();
  });
});

describe("metForWorkout", () => {
  it("uses the mean of logged exercise METs", () => {
    expect(metForWorkout("strength", [5, 6, 7])).toBe(6);
    expect(metForWorkout("cardio", [9.8, 3.5])).toBeCloseTo(6.65);
  });
  it("falls back to the type default", () => {
    expect(metForWorkout("strength", [])).toBe(5);
    expect(metForWorkout("cardio", [])).toBe(7);
    expect(metForWorkout("sport", [])).toBe(7);
    expect(metForWorkout("mobility", [0, Number.NaN])).toBe(2.5);
    expect(MET_DEFAULTS).toEqual({ strength: 5, cardio: 7, sport: 7, mobility: 2.5 });
  });
});

describe("calorieAdherence (mirrors the SQL bands)", () => {
  it("is full within ±10 %", () => {
    expect(calorieAdherence(2000, 2000)).toBe(1);
    expect(calorieAdherence(1800, 2000)).toBe(1);
    expect(calorieAdherence(2200, 2000)).toBe(1);
  });
  it("falls linearly to zero at ±50 %", () => {
    expect(calorieAdherence(2600, 2000)).toBeCloseTo(0.5);
    expect(calorieAdherence(1200, 2000)).toBeCloseTo(0.25);
    expect(calorieAdherence(3000, 2000)).toBe(0);
    expect(calorieAdherence(500, 2000)).toBe(0);
  });
  it("is null without a target or intake", () => {
    expect(calorieAdherence(2000, null)).toBeNull();
    expect(calorieAdherence(2000, 0)).toBeNull();
    expect(calorieAdherence(null, 2000)).toBeNull();
  });
});
