/** Reflection helpers (FR-JRNL-1). Pure. */

type Reflection = { reflection_well: string | null; reflection_bad: string | null; reflection_change: string | null };

/** True when none of the three prompts has text. */
export function reflectionIsEmpty(day: Reflection): boolean {
  return ![day.reflection_well, day.reflection_bad, day.reflection_change].some((v) => v && v.trim() !== "");
}
