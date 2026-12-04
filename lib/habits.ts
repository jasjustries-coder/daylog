/**
 * Habit target helpers (FR-HAB-2). Pure. A habit's target is free text; when it starts with a number
 * ("20 min", "8 glasses", "2.5 km") the habit is numeric: you log a value and it is done when value ≥ target.
 * Any other target ("No sugar", empty) is a yes/no habit.
 */

export type HabitTarget = { amount: number; unit: string };

export function parseHabitTarget(target: string | null | undefined): HabitTarget | null {
  if (!target) return null;
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(target);
  if (!match) return null;
  const amount = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, unit: match[2]!.trim() };
}

/** Done state for a logged value: numeric habits need value ≥ target; null value = not done. */
export function habitDoneFor(target: HabitTarget | null, value: number | null): boolean {
  if (value === null || !Number.isFinite(value)) return false;
  if (!target) return value > 0;
  return value >= target.amount;
}

/** "15 / 20 min" style progress label for numeric habits. */
export function formatHabitProgress(target: HabitTarget, value: number | null): string {
  const v = value === null ? 0 : value;
  return `${v} / ${target.amount}${target.unit ? ` ${target.unit}` : ""}`;
}
