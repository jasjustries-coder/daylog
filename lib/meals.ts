/** Meal helpers (FR-FOOD-1–3, FR-FOOD-7). Pure, `Intl` only. */

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack", "drink"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
  drink: "Drink",
};

/** Quantity multipliers offered on every item (FR-FOOD-3). */
export const SCALES = [0.5, 1, 1.5, 2] as const;

/**
 * Meal type guessed from the local hour: breakfast before 11, lunch before 16, snack before 19, dinner after.
 * Hours after midnight but before the day start (e.g. 01:00 with a 04:00 start) are a late snack.
 */
export function mealTypeForHour(hour: number, dayStartHour = 0): MealType {
  if (hour < dayStartHour) return "snack";
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "snack";
  return "dinner";
}

export type Nutrition = { kcal: number; protein_g: number; carbs_g: number | null; fat_g: number | null };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Values × factor, rounded to 0.1 (the column precision). Missing carbs/fat stay missing. */
export function scaleNutrition(n: Nutrition, factor: number): Nutrition {
  return {
    kcal: round1(n.kcal * factor),
    protein_g: round1(n.protein_g * factor),
    carbs_g: n.carbs_g == null ? null : round1(n.carbs_g * factor),
    fat_g: n.fat_g == null ? null : round1(n.fat_g * factor),
  };
}

/** One serving of an item: its stored totals divided by its quantity. */
export function perServing(item: Nutrition & { quantity: number }): Nutrition {
  const q = item.quantity > 0 ? item.quantity : 1;
  return scaleNutrition(item, 1 / q);
}

/** Sum of items (combo, meal totals). Carbs/fat are null only when no item has them. */
export function sumNutrition(items: readonly Nutrition[]): Nutrition {
  let kcal = 0;
  let protein = 0;
  let carbs: number | null = null;
  let fat: number | null = null;
  for (const i of items) {
    kcal += Number(i.kcal);
    protein += Number(i.protein_g);
    if (i.carbs_g != null) carbs = (carbs ?? 0) + Number(i.carbs_g);
    if (i.fat_g != null) fat = (fat ?? 0) + Number(i.fat_g);
  }
  return {
    kcal: round1(kcal),
    protein_g: round1(protein),
    carbs_g: carbs == null ? null : round1(carbs),
    fat_g: fat == null ? null : round1(fat),
  };
}

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isTime24(value: string): boolean {
  return TIME_RE.test(value.trim());
}

/**
 * Typed time → "HH:MM" for the numeric keypad: "1330" → "13:30", "930" → "09:30", "9" → "09:00",
 * "13.30" → "13:30". Returns the input trimmed when it cannot be read; validation then reports it.
 */
export function normalizeTimeInput(value: string): string {
  const v = value.trim();
  if (isTime24(v)) {
    const [h, m] = v.split(":");
    return `${h!.padStart(2, "0")}:${m}`;
  }
  const digits = v.replace(/\D/g, "");
  if (digits !== v.replace(/[\s:.]/g, "") || digits.length === 0 || digits.length > 4) return v;
  const h = digits.length <= 2 ? digits : digits.slice(0, digits.length - 2);
  const m = digits.length <= 2 ? "00" : digits.slice(-2);
  const out = `${h.padStart(2, "0")}:${m}`;
  return isTime24(out) ? out : v;
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(instant: Date, timeZone: string) {
  let f = timeFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    timeFormatters.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]));
  return {
    y: Number(p.year),
    mo: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour) % 24,
    mi: Number(p.minute),
    s: Number(p.second),
  };
}

/** "HH:MM" (24-hour) of an instant in a time zone. */
export function formatTime24(instant: Date | string, timeZone: string): string {
  const { h, mi } = partsIn(new Date(instant), timeZone);
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

/**
 * The instant for a wall-clock "HH:MM" on a Daylog day. Times before the day start hour belong to the next
 * calendar date (01:30 on the day of the 14th, with a 04:00 start, is 01:30 on the 15th).
 */
export function dayTimeToInstant(date: string, time: string, timeZone: string, dayStartHour: number): Date {
  const m = TIME_RE.exec(time.trim());
  if (!m) throw new RangeError(`Invalid time: ${time}`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const base = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) throw new RangeError(`Invalid date: ${date}`);
  if (hour < dayStartHour) base.setUTCDate(base.getUTCDate() + 1);
  const wall = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hour, minute);
  // Offset of the zone at a guess, applied twice to settle across DST changes.
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    guess = wall - (asUtc - guess);
  }
  return new Date(guess);
}
