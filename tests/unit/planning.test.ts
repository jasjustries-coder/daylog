import { describe, expect, it } from "vitest";
import { clockDelta, formatStartDelta, plannedMinutes, planVsActual } from "@/lib/plan-actual";
import {
  daysForPattern,
  describeRecurrence,
  normalizeDays,
  patternFor,
  ruleAppliesOn,
  weekdayOf,
} from "@/lib/recurrence";
import {
  blockSpan,
  layoutBlocks,
  moveSpan,
  resizeSpan,
  snap,
  timelineLabel,
  timelineRange,
  toTaskTime,
} from "@/lib/timeline";
import { dominantWorkoutType, plannedMealTotals } from "@/lib/planning";

describe("planned workout type (FR-PLAN-3)", () => {
  it("uses the most common exercise type, else strength", () => {
    expect(dominantWorkoutType([])).toBe("strength");
    expect(dominantWorkoutType(["cardio", "strength", "cardio"])).toBe("cardio");
    expect(dominantWorkoutType(["mobility", "cardio"])).toBe("cardio");
    expect(dominantWorkoutType(["unknown"])).toBe("strength");
  });
});

describe("recurrence (FR-PLAN-6)", () => {
  it("maps patterns to Postgres weekdays", () => {
    expect(daysForPattern("daily")).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(daysForPattern("weekdays")).toEqual([1, 2, 3, 4, 5]);
    expect(daysForPattern("weekly", [5, 1, 1, 9])).toEqual([1, 5]);
  });

  it("reads a stored list back as a pattern", () => {
    expect(patternFor([6, 5, 4, 3, 2, 1, 0])).toBe("daily");
    expect(patternFor([1, 2, 3, 4, 5])).toBe("weekdays");
    expect(patternFor([1, 3])).toBe("weekly");
    expect(patternFor([])).toBe("weekly");
  });

  it("describes rules Monday first", () => {
    expect(describeRecurrence([0, 1, 2, 3, 4, 5, 6])).toBe("Every day");
    expect(describeRecurrence([1, 2, 3, 4, 5])).toBe("Weekdays");
    expect(describeRecurrence([0, 1, 5])).toBe("Mon, Fri, Sun");
    expect(describeRecurrence([])).toBe("Never");
  });

  it("normalizes and matches weekdays of ISO dates", () => {
    expect(normalizeDays([3, 3, -1, 7, 1.5, 0])).toEqual([0, 3]);
    expect(weekdayOf("2026-12-01")).toBe(2); // Tuesday
    expect(weekdayOf("2026-12-06")).toBe(0); // Sunday
    expect(ruleAppliesOn([2], "2026-12-01")).toBe(true);
    expect(ruleAppliesOn([1, 3], "2026-12-01")).toBe(false);
    expect(() => weekdayOf("2026-13-01")).toThrow();
  });
});

describe("timeline (FR-PLAN-5)", () => {
  const t = (planned_start: string | null, planned_end: string | null = null, est_minutes: number | null = null) => ({
    planned_start,
    planned_end,
    est_minutes,
  });

  it("places blocks from start/end, estimate or a 30-minute default", () => {
    expect(blockSpan(t(null))).toBeNull();
    expect(blockSpan(t("09:00:00", "10:30:00"))).toEqual({ start: 540, end: 630 });
    expect(blockSpan(t("09:00", null, 45))).toEqual({ start: 540, end: 585 });
    expect(blockSpan(t("09:00"))).toEqual({ start: 540, end: 570 });
    expect(blockSpan(t("09:00", "08:00"))).toEqual({ start: 540, end: 570 });
    expect(blockSpan(t("09:00", null, 5))).toEqual({ start: 540, end: 555 });
    expect(blockSpan(t("23:00", "23:59"))).toEqual({ start: 1380, end: 1440 });
    expect(blockSpan(t("23:30", null, 120))).toEqual({ start: 1410, end: 1440 });
    expect(blockSpan(t("23:55"))).toEqual({ start: 1425, end: 1440 });
  });

  it("lays overlapping blocks side by side", () => {
    const placed = layoutBlocks([
      { start: 540, end: 600, item: "a" },
      { start: 570, end: 630, item: "b" },
      { start: 600, end: 660, item: "c" },
      { start: 700, end: 760, item: "d" },
    ]);
    const by = Object.fromEntries(placed.map((p) => [p.item, p]));
    expect([by.a!.lane, by.b!.lane, by.c!.lane]).toEqual([0, 1, 0]);
    expect([by.a!.lanes, by.b!.lanes, by.c!.lanes]).toEqual([2, 2, 2]);
    expect(by.d).toMatchObject({ lane: 0, lanes: 1 });
  });

  it("widens the default range to whole hours around blocks", () => {
    expect(timelineRange([])).toEqual({ start: 360, end: 1320 });
    expect(timelineRange([{ start: 330, end: 400 }])).toEqual({ start: 300, end: 1320 });
    expect(timelineRange([{ start: 1300, end: 1410 }])).toEqual({ start: 360, end: 1440 });
  });

  it("moves and resizes with snapping and bounds", () => {
    expect(snap(52)).toBe(45);
    expect(snap(53)).toBe(60);
    expect(moveSpan({ start: 540, end: 600 }, 37)).toEqual({ start: 570, end: 630 });
    expect(moveSpan({ start: 540, end: 600 }, -1000)).toEqual({ start: 0, end: 60 });
    expect(moveSpan({ start: 540, end: 600 }, 2000)).toEqual({ start: 1380, end: 1440 });
    expect(resizeSpan({ start: 540, end: 600 }, 22)).toEqual({ start: 540, end: 615 });
    expect(resizeSpan({ start: 540, end: 600 }, 23)).toEqual({ start: 540, end: 630 });
    expect(resizeSpan({ start: 540, end: 600 }, -200)).toEqual({ start: 540, end: 555 });
    expect(resizeSpan({ start: 540, end: 600 }, 2000)).toEqual({ start: 540, end: 1440 });
  });

  it("formats times for storage and labels", () => {
    expect(toTaskTime(570)).toBe("09:30");
    expect(toTaskTime(1440)).toBe("23:59");
    expect(timelineLabel(1440)).toBe("24:00");
    expect(timelineLabel(0)).toBe("00:00");
  });
});

describe("plan vs actual (FR-TASK-5)", () => {
  const task = { id: "t1", planned_start: "09:00:00", planned_end: "10:00:00", est_minutes: 30 };
  // 2026-12-01 09:20 IST = 03:50 UTC.
  const entries = [
    { task_id: "t1", started_at: "2026-12-01T04:30:00Z", ended_at: "2026-12-01T05:00:00Z" },
    { task_id: "t1", started_at: "2026-12-01T03:50:00Z", ended_at: "2026-12-01T04:15:00Z" },
    { task_id: "other", started_at: "2026-12-01T01:00:00Z", ended_at: "2026-12-01T02:00:00Z" },
  ];

  it("planned minutes from times, else estimate", () => {
    expect(plannedMinutes(task)).toBe(60);
    expect(plannedMinutes({ ...task, planned_end: null })).toBe(30);
    expect(plannedMinutes({ planned_start: null, planned_end: null, est_minutes: null })).toBeNull();
    expect(plannedMinutes({ planned_start: "23:00", planned_end: "23:59", est_minutes: null })).toBe(60);
  });

  it("sums finished entries and finds the first start", () => {
    const r = planVsActual(task, entries, "Asia/Kolkata");
    expect(r).toEqual({
      plannedMinutes: 60,
      trackedMinutes: 55,
      plannedStart: "09:00",
      actualStart: "09:20",
      startDelta: 20,
      running: false,
    });
  });

  it("counts a running entry as started but not tracked", () => {
    const r = planVsActual(
      task,
      [{ task_id: "t1", started_at: "2026-12-01T03:20:00Z", ended_at: null }],
      "Asia/Kolkata",
    );
    expect(r).toMatchObject({ trackedMinutes: 0, actualStart: "08:50", startDelta: -10, running: true });
  });

  it("has no start comparison without data", () => {
    const r = planVsActual({ ...task, planned_start: null }, [], "Asia/Kolkata");
    expect(r).toMatchObject({ trackedMinutes: 0, actualStart: null, startDelta: null, plannedStart: null });
  });

  it("wraps clock deltas across midnight and formats them", () => {
    expect(clockDelta(23 * 60 + 50, 10)).toBe(20);
    expect(clockDelta(10, 23 * 60 + 50)).toBe(-20);
    expect(formatStartDelta(4)).toBe("on time");
    expect(formatStartDelta(-5)).toBe("on time");
    expect(formatStartDelta(20)).toBe("20m late");
    expect(formatStartDelta(-65)).toBe("1h 5m early");
    expect(formatStartDelta(120)).toBe("2h late");
  });
});

describe("planned meal totals (FR-PLAN-4)", () => {
  it("adds kcal and protein and compares with targets", () => {
    const r = plannedMealTotals(
      [
        { kcal: 350, protein_g: 12 },
        { kcal: "450.5", protein_g: "30" },
      ],
      { kcal: 2000, protein: 120 },
    );
    expect(r).toEqual({ kcal: 800.5, protein_g: 42, kcalLeft: 1199.5, proteinLeft: 78 });
  });

  it("has no remainder without targets", () => {
    expect(plannedMealTotals([], { kcal: null, protein: null })).toEqual({
      kcal: 0,
      protein_g: 0,
      kcalLeft: null,
      proteinLeft: null,
    });
  });
});
