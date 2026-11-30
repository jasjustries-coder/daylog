import { describe, expect, it } from "vitest";
import {
  dayTimeToInstant,
  formatTime24,
  isTime24,
  mealTypeForHour,
  normalizeTimeInput,
  perServing,
  scaleNutrition,
  sumNutrition,
} from "@/lib/meals";

const IST = "Asia/Kolkata";

describe("mealTypeForHour", () => {
  it("follows the breakfast / lunch / snack / dinner bands", () => {
    expect(mealTypeForHour(4)).toBe("breakfast");
    expect(mealTypeForHour(10)).toBe("breakfast");
    expect(mealTypeForHour(11)).toBe("lunch");
    expect(mealTypeForHour(15)).toBe("lunch");
    expect(mealTypeForHour(16)).toBe("snack");
    expect(mealTypeForHour(18)).toBe("snack");
    expect(mealTypeForHour(19)).toBe("dinner");
    expect(mealTypeForHour(23)).toBe("dinner");
  });

  it("treats hours before the day start as a late snack", () => {
    expect(mealTypeForHour(1, 4)).toBe("snack");
    expect(mealTypeForHour(4, 4)).toBe("breakfast");
    expect(mealTypeForHour(1)).toBe("breakfast");
  });
});

describe("nutrition math", () => {
  const rice = { kcal: 200, protein_g: 4.2, carbs_g: 44, fat_g: null };

  it("scales and rounds to 0.1, keeping missing values missing", () => {
    expect(scaleNutrition(rice, 1.5)).toEqual({ kcal: 300, protein_g: 6.3, carbs_g: 66, fat_g: null });
    expect(scaleNutrition(rice, 0.5)).toEqual({ kcal: 100, protein_g: 2.1, carbs_g: 22, fat_g: null });
  });

  it("derives one serving from totals and quantity", () => {
    expect(perServing({ kcal: 300, protein_g: 6.3, carbs_g: 66, fat_g: null, quantity: 1.5 })).toEqual(rice);
    expect(perServing({ ...rice, quantity: 0 })).toEqual(rice);
  });

  it("sums items; carbs/fat null only when no item has them", () => {
    expect(sumNutrition([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: null, fat_g: null });
    expect(sumNutrition([rice, { kcal: 90.5, protein_g: 6, carbs_g: null, fat_g: 7 }])).toEqual({
      kcal: 290.5,
      protein_g: 10.2,
      carbs_g: 44,
      fat_g: 7,
    });
  });
});

describe("24-hour times", () => {
  it("validates HH:MM", () => {
    expect(isTime24("07:05")).toBe(true);
    expect(isTime24("23:59")).toBe(true);
    expect(isTime24("7:05")).toBe(true);
    expect(isTime24("24:00")).toBe(false);
    expect(isTime24("12:60")).toBe(false);
    expect(isTime24("noon")).toBe(false);
  });

  it("normalizes keypad input", () => {
    expect(normalizeTimeInput("1330")).toBe("13:30");
    expect(normalizeTimeInput("930")).toBe("09:30");
    expect(normalizeTimeInput("9")).toBe("09:00");
    expect(normalizeTimeInput("7:05")).toBe("07:05");
    expect(normalizeTimeInput(" 13.30 ")).toBe("13:30");
    expect(normalizeTimeInput("2575")).toBe("2575");
    expect(normalizeTimeInput("noon")).toBe("noon");
  });

  it("formats an instant in the zone", () => {
    expect(formatTime24("2026-11-30T07:45:00Z", IST)).toBe("13:15");
    expect(formatTime24(new Date("2026-11-30T18:30:00Z"), IST)).toBe("00:00");
  });

  it("maps a wall time on a day to an instant", () => {
    expect(dayTimeToInstant("2026-11-30", "13:15", IST, 4).toISOString()).toBe("2026-11-30T07:45:00.000Z");
  });

  it("puts times before the day start on the next calendar date", () => {
    expect(dayTimeToInstant("2026-11-30", "01:30", IST, 4).toISOString()).toBe("2026-11-30T20:00:00.000Z");
  });

  it("handles DST zones", () => {
    // New York, 2026-03-08 is the spring-forward day; 12:00 is EDT (UTC-4).
    expect(dayTimeToInstant("2026-03-08", "12:00", "America/New_York", 0).toISOString()).toBe(
      "2026-03-08T16:00:00.000Z",
    );
    expect(dayTimeToInstant("2026-01-08", "12:00", "America/New_York", 0).toISOString()).toBe(
      "2026-01-08T17:00:00.000Z",
    );
  });

  it("rejects bad input", () => {
    expect(() => dayTimeToInstant("2026-11-30", "25:00", IST, 4)).toThrow(RangeError);
    expect(() => dayTimeToInstant("nope", "10:00", IST, 4)).toThrow(RangeError);
  });
});
