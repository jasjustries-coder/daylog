import { describe, expect, it } from "vitest";
import {
  addMonths,
  buildMonthGrid,
  classifyDate,
  daysInMonth,
  formatDuration,
  formatMinutes,
  formatMonth,
  isIsoMonth,
  monthOf,
  monthRange,
  scoreBucket,
} from "@/lib/history";

describe("months", () => {
  it("validates YYYY-MM", () => {
    expect(isIsoMonth("2026-11")).toBe(true);
    expect(isIsoMonth("2026-13")).toBe(false);
    expect(isIsoMonth("2026-1")).toBe(false);
    expect(isIsoMonth("2026-11-01")).toBe(false);
  });

  it("adds months across year boundaries", () => {
    expect(addMonths("2026-11", 1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-03", -14)).toBe("2025-01");
    expect(() => addMonths("nope", 1)).toThrow(RangeError);
  });

  it("knows month lengths and leap years", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-11")).toBe(30);
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("takes the month of a date", () => {
    expect(monthOf("2026-11-30")).toBe("2026-11");
    expect(() => monthOf("2026-02-30")).toThrow(RangeError);
  });

  it("formats a month", () => {
    expect(formatMonth("2026-11")).toBe("November 2026");
  });
});

describe("buildMonthGrid", () => {
  it("starts weeks on Monday and pads with neighbouring days", () => {
    // 1 Nov 2026 is a Sunday → six leading October days.
    const weeks = buildMonthGrid("2026-11");
    expect(weeks[0]![0]).toEqual({ date: "2026-10-26", inMonth: false });
    expect(weeks[0]![6]).toEqual({ date: "2026-11-01", inMonth: true });
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    const last = weeks.at(-1)!;
    expect(last[0]!.date).toBe("2026-11-30");
    expect(last[6]).toEqual({ date: "2026-12-06", inMonth: false });
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(30);
  });

  it("uses four weeks when February starts on Monday", () => {
    // 1 Feb 2027 is a Monday, 28 days.
    const weeks = buildMonthGrid("2027-02");
    expect(weeks).toHaveLength(4);
    expect(weeks[0]![0]).toEqual({ date: "2027-02-01", inMonth: true });
    expect(weeks[3]![6]).toEqual({ date: "2027-02-28", inMonth: true });
  });

  it("uses six weeks when needed", () => {
    // 1 Aug 2027 is a Sunday, 31 days → 6 + 31 = 37 cells → 6 weeks.
    expect(buildMonthGrid("2027-08")).toHaveLength(6);
  });
});

describe("scoreBucket", () => {
  it("is 0 for no data", () => {
    expect(scoreBucket(null)).toBe(0);
    expect(scoreBucket(undefined)).toBe(0);
    expect(scoreBucket(Number.NaN)).toBe(0);
  });

  it("splits 0–100 into five steps", () => {
    expect(scoreBucket(0)).toBe(1);
    expect(scoreBucket(19)).toBe(1);
    expect(scoreBucket(20)).toBe(2);
    expect(scoreBucket(59)).toBe(3);
    expect(scoreBucket(60)).toBe(4);
    expect(scoreBucket(79)).toBe(4);
    expect(scoreBucket(80)).toBe(5);
    expect(scoreBucket(100)).toBe(5);
  });

  it("clamps out-of-range values", () => {
    expect(scoreBucket(-5)).toBe(1);
    expect(scoreBucket(140)).toBe(5);
  });
});

describe("formatters", () => {
  it("formats minutes", () => {
    expect(formatMinutes(0)).toBe("0 m");
    expect(formatMinutes(45)).toBe("45 m");
    expect(formatMinutes(125)).toBe("2 h 05 m");
    expect(formatMinutes(null)).toBe("0 m");
  });

  it("formats durations", () => {
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBe("0:00");
  });
});

describe("classifyDate", () => {
  it("separates invalid, future, today and past", () => {
    expect(classifyDate("2026-02-30", "2026-11-30")).toBe("invalid");
    expect(classifyDate("garbage", "2026-11-30")).toBe("invalid");
    expect(classifyDate("2026-12-01", "2026-11-30")).toBe("future");
    expect(classifyDate("2026-11-30", "2026-11-30")).toBe("today");
    expect(classifyDate("2026-11-01", "2026-11-30")).toBe("past");
  });
});
