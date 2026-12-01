import { describe, expect, it } from "vitest";
import { bestRecords, detectPrEvents, estimate1rm, prKindsBySet, type PrSet } from "@/lib/prs";

let n = 0;
function set(workout: string, date: string, weight: number | null, reps: number | null, exercise = "bench"): PrSet {
  n += 1;
  return { id: `s${n}`, exercise_id: exercise, workout_id: workout, date, weight_kg: weight, reps };
}

describe("estimate1rm (Epley)", () => {
  it("is weight × (1 + reps / 30), rounded to 0.1 kg", () => {
    expect(estimate1rm(100, 10)).toBe(133.3);
    expect(estimate1rm(60, 5)).toBe(70);
    expect(estimate1rm(100, 1)).toBe(103.3);
  });

  it("is null without a load or reps", () => {
    expect(estimate1rm(0, 10)).toBeNull();
    expect(estimate1rm(100, 0)).toBeNull();
    expect(estimate1rm(null, 5)).toBeNull();
    expect(estimate1rm(100, null)).toBeNull();
  });
});

describe("detectPrEvents", () => {
  it("treats the first workout of an exercise as the baseline", () => {
    const sets = [set("w1", "2026-11-01", 60, 10), set("w1", "2026-11-01", 65, 10)];
    expect(detectPrEvents(sets)).toEqual([]);
  });

  it("flags a heavier weight and a better estimated 1RM in a later workout", () => {
    const a = set("w1", "2026-11-01", 60, 10);
    const b = set("w2", "2026-11-03", 65, 8);
    const events = detectPrEvents([a, b]);
    expect(events).toEqual([
      expect.objectContaining({ set_id: b.id, kind: "weight", value: 65, previous: 60, date: "2026-11-03" }),
      expect.objectContaining({ set_id: b.id, kind: "e1rm", value: 82.3, previous: 80 }),
    ]);
  });

  it("can break only the 1RM (more reps at the same weight)", () => {
    const events = detectPrEvents([set("w1", "2026-11-01", 60, 8), set("w2", "2026-11-02", 60, 10)]);
    expect(events.map((e) => e.kind)).toEqual(["e1rm"]);
  });

  it("can break only the weight (heavier for fewer reps)", () => {
    const events = detectPrEvents([set("w1", "2026-11-01", 60, 10), set("w2", "2026-11-02", 62.5, 2)]);
    expect(events.map((e) => e.kind)).toEqual(["weight"]);
  });

  it("needs to beat, not tie, the record", () => {
    expect(detectPrEvents([set("w1", "2026-11-01", 60, 10), set("w2", "2026-11-02", 60, 10)])).toEqual([]);
  });

  it("compares against earlier sets of the same workout too", () => {
    const a = set("w1", "2026-11-01", 60, 10);
    const b = set("w2", "2026-11-02", 62.5, 10);
    const c = set("w2", "2026-11-02", 62.5, 10);
    const d = set("w2", "2026-11-02", 65, 10);
    const ids = detectPrEvents([a, b, c, d]).map((e) => e.set_id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(c.id);
    expect(ids).toContain(d.id);
  });

  it("keeps exercises apart and skips sets without load", () => {
    const sets = [
      set("w1", "2026-11-01", 100, 5, "squat"),
      set("w1", "2026-11-01", 60, 10, "bench"),
      set("w2", "2026-11-02", 70, 10, "bench"),
      set("w2", "2026-11-02", 90, 5, "squat"),
      set("w2", "2026-11-02", null, 20, "squat"),
      set("w3", "2026-11-03", 0, 20, "squat"),
    ];
    const events = detectPrEvents(sets);
    expect(events.every((e) => e.exercise_id === "bench")).toBe(true);
  });
});

describe("prKindsBySet and bestRecords", () => {
  it("groups kinds per set", () => {
    const a = set("w1", "2026-11-01", 60, 10);
    const b = set("w2", "2026-11-02", 70, 10);
    expect(prKindsBySet(detectPrEvents([a, b])).get(b.id)).toEqual(["weight", "e1rm"]);
  });

  it("returns the best weight and the best 1RM, possibly from different sets", () => {
    const heavy = set("w1", "2026-11-01", 100, 1);
    const volume = set("w2", "2026-11-02", 90, 8);
    const r = bestRecords([heavy, volume]).get("bench")!;
    expect(r.weight).toEqual({ value: 100, reps: 1, date: "2026-11-01", set_id: heavy.id });
    expect(r.e1rm).toEqual({ value: 114, weight_kg: 90, reps: 8, date: "2026-11-02", set_id: volume.id });
  });

  it("is empty without loaded sets", () => {
    expect(bestRecords([set("w1", "2026-11-01", null, 10)]).size).toBe(0);
  });
});
