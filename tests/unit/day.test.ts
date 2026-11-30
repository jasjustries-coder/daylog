import { describe, expect, it } from "vitest";
import { addDays, deriveDayStatus, isIsoDate, localDateFor, todayFor, weekdayOf } from "@/lib/day";

const IST = "Asia/Kolkata";

describe("localDateFor", () => {
  it("puts 01:30 IST on the 15th on the 14th (PRD FR-DAY-2)", () => {
    // 01:30 IST = 20:00 UTC the previous day.
    expect(localDateFor(new Date("2026-11-14T20:00:00Z"), IST, 4)).toBe("2026-11-14");
  });

  it("switches days exactly at the start hour", () => {
    // 03:59:59 IST on the 15th → still the 14th; 04:00 IST → the 15th.
    expect(localDateFor(new Date("2026-11-14T22:29:59Z"), IST, 4)).toBe("2026-11-14");
    expect(localDateFor(new Date("2026-11-14T22:30:00Z"), IST, 4)).toBe("2026-11-15");
  });

  it("uses the local date, not the UTC date, near UTC midnight", () => {
    // 23:30 UTC on the 14th = 05:00 IST on the 15th.
    expect(localDateFor(new Date("2026-11-14T23:30:00Z"), IST, 4)).toBe("2026-11-15");
    // 00:30 UTC on the 15th = 06:00 IST on the 15th.
    expect(localDateFor(new Date("2026-11-15T00:30:00Z"), IST, 4)).toBe("2026-11-15");
    // 18:00 UTC on the 14th = 23:30 IST on the 14th.
    expect(localDateFor(new Date("2026-11-14T18:00:00Z"), IST, 4)).toBe("2026-11-14");
  });

  it("with a midnight start behaves like the plain local date", () => {
    expect(localDateFor(new Date("2026-11-14T20:00:00Z"), IST, 0)).toBe("2026-11-15");
  });

  it("handles month and year boundaries", () => {
    // 02:00 IST on 1 Jan 2027 → 31 Dec 2026.
    expect(localDateFor(new Date("2026-12-31T20:30:00Z"), IST, 4)).toBe("2026-12-31");
    // 02:00 IST on 1 Mar 2028 (leap year) → 29 Feb.
    expect(localDateFor(new Date("2028-02-29T20:30:00Z"), IST, 4)).toBe("2028-02-29");
  });

  it("respects other time zones", () => {
    // 10:00 UTC = 05:00 in New York (EST) → same day with a 4 AM start, previous day with a 6 AM start.
    expect(localDateFor(new Date("2026-11-15T10:00:00Z"), "America/New_York", 4)).toBe("2026-11-15");
    expect(localDateFor(new Date("2026-11-15T10:00:00Z"), "America/New_York", 6)).toBe("2026-11-14");
  });
});

describe("addDays", () => {
  it("adds and subtracts across months and years", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-11-15", 0)).toBe("2026-11-15");
  });
  it("rejects invalid dates", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
    expect(() => addDays("nope", 1)).toThrow(RangeError);
  });
});

describe("isIsoDate", () => {
  it("accepts real calendar dates only", () => {
    expect(isIsoDate("2026-11-30")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-11-31")).toBe(false);
    expect(isIsoDate("26-11-30")).toBe(false);
  });
});

describe("todayFor", () => {
  it("reads the timezone and day start hour from the profile", () => {
    const now = new Date("2026-11-14T20:00:00Z"); // 01:30 IST on the 15th
    expect(todayFor({ timezone: IST, day_start_hour: 4 }, now)).toBe("2026-11-14");
    expect(todayFor({ timezone: IST, day_start_hour: 1 }, now)).toBe("2026-11-15");
  });
});

describe("weekdayOf", () => {
  it("matches Postgres dow (0 = Sunday)", () => {
    expect(weekdayOf("2027-01-03")).toBe(0);
    expect(weekdayOf("2027-01-04")).toBe(1);
    expect(weekdayOf("2027-01-09")).toBe(6);
  });
});

describe("deriveDayStatus", () => {
  const today = "2026-11-30";
  it("is closed when closed_at is set", () => {
    expect(deriveDayStatus({ date: today, today, closedAt: "2026-11-30T17:00:00Z", hasActivity: true })).toBe("closed");
  });
  it("is closed once the next day started", () => {
    expect(deriveDayStatus({ date: "2026-11-29", today, closedAt: null, hasActivity: false })).toBe("closed");
  });
  it("is in progress after the first log, planned before", () => {
    expect(deriveDayStatus({ date: today, today, closedAt: null, hasActivity: true })).toBe("in_progress");
    expect(deriveDayStatus({ date: today, today, closedAt: null, hasActivity: false })).toBe("planned");
    expect(deriveDayStatus({ date: "2026-12-01", today, closedAt: null, hasActivity: false })).toBe("planned");
  });
});
