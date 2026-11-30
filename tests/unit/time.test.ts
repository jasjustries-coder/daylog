import { describe, expect, it } from "vitest";
import {
  dayTimeToInstant,
  dbTimeToHm,
  formatDuration,
  formatHm,
  instantToHm,
  isEvening,
  minutesBetween,
  normalizeHm,
  parseHm,
  zonedTimeToInstant,
} from "@/lib/time";

const IST = "Asia/Kolkata";

describe("parseHm", () => {
  it.each([
    ["14:00", 840],
    ["14.30", 870],
    ["9:05", 545],
    ["1400", 840],
    ["930", 570],
    ["9", 540],
    ["00:00", 0],
    ["23:59", 1439],
    [" 7h15 ", 435],
  ])("%s → %i", (input, minutes) => {
    expect(parseHm(input)).toBe(minutes);
  });

  it.each(["", "24:00", "12:60", "abc", "12345", "1:5", "-1"])("rejects %j", (input) => {
    expect(parseHm(input)).toBeNull();
  });
});

describe("formatHm / normalizeHm / dbTimeToHm", () => {
  it("pads and wraps", () => {
    expect(formatHm(545)).toBe("09:05");
    expect(formatHm(1440 + 60)).toBe("01:00");
    expect(formatHm(-60)).toBe("23:00");
  });
  it("normalises input", () => {
    expect(normalizeHm("930")).toBe("09:30");
    expect(normalizeHm("nope")).toBeNull();
  });
  it("trims Postgres seconds", () => {
    expect(dbTimeToHm("14:00:00")).toBe("14:00");
    expect(dbTimeToHm(null)).toBeNull();
  });
});

describe("zonedTimeToInstant", () => {
  it("converts IST wall time to UTC", () => {
    expect(zonedTimeToInstant("2026-11-30", 14 * 60, IST).toISOString()).toBe("2026-11-30T08:30:00.000Z");
  });
  it("handles a DST zone on both sides of the change", () => {
    // New York: EDT (-4) before 1 Nov 2026, EST (-5) after.
    expect(zonedTimeToInstant("2026-10-30", 9 * 60, "America/New_York").toISOString()).toBe(
      "2026-10-30T13:00:00.000Z",
    );
    expect(zonedTimeToInstant("2026-11-02", 9 * 60, "America/New_York").toISOString()).toBe(
      "2026-11-02T14:00:00.000Z",
    );
  });
});

describe("dayTimeToInstant", () => {
  it("keeps times after the day start on the same date", () => {
    expect(dayTimeToInstant("2026-11-30", 14 * 60, IST, 4).toISOString()).toBe("2026-11-30T08:30:00.000Z");
  });
  it("moves times before the day start to the next date", () => {
    // 01:30 on the day 30 Nov is 1 Dec 01:30 IST = 30 Nov 20:00 UTC.
    expect(dayTimeToInstant("2026-11-30", 90, IST, 4).toISOString()).toBe("2026-11-30T20:00:00.000Z");
  });
});

describe("instantToHm / minutesBetween / formatDuration", () => {
  it("shows local wall time", () => {
    expect(instantToHm("2026-11-30T08:30:00Z", IST)).toBe("14:00");
  });
  it("counts whole minutes, never negative", () => {
    expect(minutesBetween("2026-11-30T08:30:00Z", "2026-11-30T11:00:00Z")).toBe(150);
    expect(minutesBetween("2026-11-30T11:00:00Z", "2026-11-30T08:30:00Z")).toBe(0);
  });
  it("formats durations", () => {
    expect(formatDuration(150)).toBe("2h 30m");
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(120)).toBe("2h");
    expect(formatDuration(0)).toBe("0m");
  });
});

describe("isEvening", () => {
  it("is false in the afternoon and true from 18:00 until the day start", () => {
    expect(isEvening(new Date("2026-11-30T12:29:00Z"), IST, 4)).toBe(false); // 17:59 IST
    expect(isEvening(new Date("2026-11-30T12:30:00Z"), IST, 4)).toBe(true); // 18:00 IST
    expect(isEvening(new Date("2026-11-30T20:00:00Z"), IST, 4)).toBe(true); // 01:30 IST
    expect(isEvening(new Date("2026-11-30T22:30:00Z"), IST, 4)).toBe(false); // 04:00 IST
  });
});
