import { describe, expect, it } from "vitest";
import { impliedEnd, nextFreeSlot, slotDefaults } from "@/lib/timeline";

const t = (planned_start: string | null, planned_end: string | null = null, est_minutes: number | null = null) => ({
  planned_start,
  planned_end,
  est_minutes,
});

describe("nextFreeSlot (FR-PLAN-1/5)", () => {
  it("starts at 09:00 when nothing has a time", () => {
    expect(nextFreeSlot([])).toEqual({ start: 540, end: 570 });
    expect(nextFreeSlot([t(null), t(null, null, 45)])).toEqual({ start: 540, end: 570 });
  });

  it("follows the latest planned end, rounded up to the half hour", () => {
    expect(nextFreeSlot([t("09:00:00", "10:00:00")])).toEqual({ start: 600, end: 630 });
    expect(nextFreeSlot([t("09:00:00", "10:10:00"), t("07:00:00", "08:00:00")])).toEqual({ start: 630, end: 660 });
    // Without an end the block lasts its estimate (or 30 minutes).
    expect(nextFreeSlot([t("13:00:00", null, 45)])).toEqual({ start: 840, end: 870 });
    expect(nextFreeSlot([t("06:00:00")])).toEqual({ start: 390, end: 420 });
  });

  it("never runs past midnight", () => {
    expect(nextFreeSlot([t("22:00:00", "23:45:00")])).toEqual({ start: 1410, end: 1440 });
    expect(nextFreeSlot([t("23:00:00", "23:59:00")])).toEqual({ start: 1410, end: 1440 });
    expect(nextFreeSlot([], 60)).toEqual({ start: 540, end: 600 });
  });

  it("turns a slot into form defaults, storing midnight as 23:59", () => {
    expect(slotDefaults({ start: 540, end: 570 })).toEqual({ start: "09:00", end: "09:30", est: 30 });
    expect(slotDefaults({ start: 1410, end: 1440 })).toEqual({ start: "23:30", end: "23:59", est: 30 });
  });
});

describe("impliedEnd", () => {
  it("adds the estimate, or 30 minutes, to a valid start", () => {
    expect(impliedEnd("09:00", null)).toBe("09:30");
    expect(impliedEnd("0915", 45)).toBe("10:00");
    expect(impliedEnd("23:00", 120)).toBe("23:59");
    expect(impliedEnd("", 30)).toBeNull();
    expect(impliedEnd("25:00", 30)).toBeNull();
  });
});
