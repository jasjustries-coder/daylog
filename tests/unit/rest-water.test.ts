import { describe, expect, it } from "vitest";
import {
  REST_DEFAULT_S,
  REST_MAX_S,
  REST_MIN_S,
  adjustRest,
  clampRest,
  formatRest,
  parseStoredRest,
  secondsLeft,
} from "@/lib/rest-timer";
import { applyWater, waterPercent } from "@/lib/water";

describe("rest timer", () => {
  it("defaults to 90 s and reads stored values leniently", () => {
    expect(parseStoredRest(null)).toBe(REST_DEFAULT_S);
    expect(parseStoredRest("")).toBe(REST_DEFAULT_S);
    expect(parseStoredRest("abc")).toBe(REST_DEFAULT_S);
    expect(parseStoredRest("120")).toBe(120);
    expect(parseStoredRest("1")).toBe(REST_MIN_S);
    expect(parseStoredRest("99999")).toBe(REST_MAX_S);
  });

  it("clamps to 15 s – 10 min", () => {
    expect(clampRest(0)).toBe(15);
    expect(clampRest(601)).toBe(600);
    expect(clampRest(Number.NaN)).toBe(REST_DEFAULT_S);
  });

  it("counts whole seconds up, never below zero", () => {
    expect(secondsLeft(10_000, 0)).toBe(10);
    expect(secondsLeft(10_000, 9_001)).toBe(1);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 20_000)).toBe(0);
  });

  it("formats m:ss", () => {
    expect(formatRest(90)).toBe("1:30");
    expect(formatRest(5)).toBe("0:05");
    expect(formatRest(-3)).toBe("0:00");
  });

  it("±15 s moves the end and the remembered length", () => {
    expect(adjustRest({ endsAt: 60_000, duration: 90 }, 15, 0)).toEqual({ endsAt: 75_000, duration: 105 });
    expect(adjustRest({ endsAt: 60_000, duration: 90 }, -15, 0)).toEqual({ endsAt: 45_000, duration: 75 });
    // Never ends in the past, and the length stays at least 15 s.
    expect(adjustRest({ endsAt: 5_000, duration: 15 }, -15, 0)).toEqual({ endsAt: 0, duration: 15 });
  });
});

describe("water", () => {
  it("adds and subtracts, never below 0", () => {
    expect(applyWater(0, 250)).toBe(250);
    expect(applyWater(null, 250)).toBe(250);
    expect(applyWater(500, -250)).toBe(250);
    expect(applyWater(100, -250)).toBe(0);
  });

  it("percent of target, capped at 100, 0 without a target", () => {
    expect(waterPercent(1500, 3000)).toBe(50);
    expect(waterPercent(4000, 3000)).toBe(100);
    expect(waterPercent(1000, null)).toBe(0);
    expect(waterPercent(1000, 0)).toBe(0);
  });
});
