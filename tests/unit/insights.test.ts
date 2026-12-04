import { describe, expect, it } from "vitest";
import {
  completionRate,
  daysBetween,
  formatDelta,
  gymStreaks,
  loggedDayCount,
  MAX_RANGE_DAYS,
  movingAverage,
  rangeHref,
  resolveRange,
  shortDate,
  usableFactors,
  type FactorStat,
  type GymDay,
} from "@/lib/insights";
import { insightsRangeSchema } from "@/lib/schemas/insights";

const TODAY = "2026-12-01";

describe("resolveRange", () => {
  it("defaults to the last 30 days including today", () => {
    expect(resolveRange({}, TODAY)).toEqual({ kind: "30d", from: "2026-11-02", to: TODAY });
    expect(resolveRange({ range: "bogus" }, TODAY).kind).toBe("30d");
  });

  it("resolves every preset", () => {
    expect(resolveRange({ range: "7d" }, TODAY)).toEqual({ kind: "7d", from: "2026-11-25", to: TODAY });
    expect(resolveRange({ range: "90d" }, TODAY).from).toBe("2026-09-03");
    expect(resolveRange({ range: "1y" }, TODAY).from).toBe("2025-12-02");
    expect(resolveRange({ range: ["7d", "1y"] }, TODAY).kind).toBe("7d");
  });

  it("accepts custom ranges, swapping and clamping bad input", () => {
    expect(resolveRange({ range: "custom", from: "2026-10-01", to: "2026-10-15" }, TODAY)).toEqual({
      kind: "custom",
      from: "2026-10-01",
      to: "2026-10-15",
    });
    expect(resolveRange({ range: "custom", from: "2026-10-15", to: "2026-10-01" }, TODAY)).toMatchObject({
      from: "2026-10-01",
      to: "2026-10-15",
    });
    expect(resolveRange({ range: "custom", from: "2026-11-20", to: "2027-01-01" }, TODAY).to).toBe(TODAY);
    const long = resolveRange({ range: "custom", from: "2000-01-01", to: "2026-11-30" }, TODAY);
    expect(daysBetween(long.from, long.to)).toBe(MAX_RANGE_DAYS);
  });

  it("falls back to the default when custom dates are missing or invalid", () => {
    expect(resolveRange({ range: "custom", from: "2026-02-30", to: "2026-03-01" }, TODAY).kind).toBe("30d");
    expect(resolveRange({ range: "custom" }, TODAY).kind).toBe("30d");
  });

  it("builds hrefs", () => {
    expect(rangeHref({ kind: "7d" })).toBe("/insights?range=7d");
    expect(rangeHref({ kind: "custom", from: "2026-10-01", to: "2026-10-02" })).toBe(
      "/insights?range=custom&from=2026-10-01&to=2026-10-02",
    );
  });
});

describe("insightsRangeSchema", () => {
  it("validates dates, order and span", () => {
    expect(insightsRangeSchema.safeParse({ from: "2026-11-01", to: "2026-11-30" }).success).toBe(true);
    expect(insightsRangeSchema.safeParse({ from: "2026-11-30", to: "2026-11-01" }).success).toBe(false);
    expect(insightsRangeSchema.safeParse({ from: "2026-11-1", to: "2026-11-30" }).success).toBe(false);
    expect(insightsRangeSchema.safeParse({ from: "2020-01-01", to: "2026-11-30" }).success).toBe(false);
  });
});

describe("movingAverage", () => {
  it("averages the trailing window and skips gaps", () => {
    expect(movingAverage([70, 72, null, 74], 3)).toEqual([70, 71, 71, 73]);
  });

  it("is null when the window has no values", () => {
    expect(movingAverage([null, null, 70, null, null, null], 2)).toEqual([null, null, 70, 70, null, null]);
  });

  it("uses a 7-day window by default", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(movingAverage(values).at(-1)).toBe(5);
  });
});

describe("gymStreaks", () => {
  const day = (gymStatus: string | null, gymWent = gymStatus === "went"): GymDay => ({
    date: "x",
    gymStatus,
    gymWent,
  });

  it("counts consecutive gym days; rest days keep the streak without adding to it", () => {
    const days = [day("went"), day("went"), day("skipped"), day("went"), day("rest_day"), day("went")];
    expect(gymStreaks(days)).toEqual({ current: 2, longest: 2 });
  });

  it("an unlogged day breaks the streak, except the last (still open) day", () => {
    expect(gymStreaks([day("went"), day(null), day("went"), day(null)])).toEqual({ current: 1, longest: 1 });
    expect(gymStreaks([day("went"), day("went"), day("went")])).toEqual({ current: 3, longest: 3 });
  });

  it("a logged workout counts even without a gym status", () => {
    expect(gymStreaks([day(null, true), day(null, true)])).toEqual({ current: 2, longest: 2 });
  });

  it("is zero for an empty range", () => {
    expect(gymStreaks([])).toEqual({ current: 0, longest: 0 });
  });
});

describe("usableFactors", () => {
  const f = (over: Partial<FactorStat>): FactorStat => ({
    key: "k",
    label: "Factor",
    kind: "built_in",
    withDays: 5,
    withoutDays: 5,
    scoreWith: 70,
    scoreWithout: 60,
    moodWith: 4,
    moodWithout: 3,
    ...over,
  });

  it("drops factors with fewer than 5 days on either side", () => {
    const rows = [f({ key: "a" }), f({ key: "b", withDays: 4 }), f({ key: "c", withoutDays: 4 })];
    expect(usableFactors(rows).map((r) => r.key)).toEqual(["a"]);
  });

  it("drops factors with nothing to compare", () => {
    const rows = [f({ key: "a", scoreWith: null, moodWith: null })];
    expect(usableFactors(rows)).toEqual([]);
  });

  it("sorts by the biggest score difference, either direction", () => {
    const rows = [
      f({ key: "small", scoreWith: 61 }),
      f({ key: "negative", scoreWith: 40 }),
      f({ key: "big", scoreWith: 75 }),
    ];
    expect(usableFactors(rows).map((r) => r.key)).toEqual(["negative", "big", "small"]);
  });

  it("honours a custom minimum", () => {
    expect(usableFactors([f({ withDays: 2, withoutDays: 2 })], 2)).toHaveLength(1);
  });
});

describe("small formatters", () => {
  it("computes completion rate", () => {
    expect(completionRate(3, 4)).toBe(75);
    expect(completionRate(0, 0)).toBeNull();
    expect(completionRate(5, 4)).toBe(100);
  });

  it("formats deltas", () => {
    expect(formatDelta(70, 58)).toBe("+12");
    expect(formatDelta(3.2, 3.7, 1)).toBe("−0.5");
    expect(formatDelta(3, 3)).toBe("±0");
    expect(formatDelta(null, 3)).toBe("–");
  });

  it("formats short dates and counts logged days", () => {
    expect(shortDate("2026-11-03")).toBe("3 Nov");
    expect(loggedDayCount([{ logged: true }, { logged: false }])).toBe(1);
    expect(daysBetween("2026-11-01", "2026-11-01")).toBe(1);
  });
});
