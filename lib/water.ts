/** Water tracker helpers (FR-FOOD-6). Pure. */

/** One tap adds a glass. */
export const WATER_STEP_ML = 250;

/** New total after a tap; never below 0 (mirrors the add_water SQL function). */
export function applyWater(currentMl: number | null | undefined, deltaMl: number): number {
  return Math.max(0, (currentMl ?? 0) + deltaMl);
}

/** Percent of the target for the progress bar, 0–100; 0 without a target. */
export function waterPercent(ml: number, targetMl: number | null | undefined): number {
  if (!targetMl || targetMl <= 0) return 0;
  return Math.min(100, Math.round((ml / targetMl) * 100));
}
