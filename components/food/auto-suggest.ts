"use client";

/**
 * Set by camera-first meal logging so the meal screen asks for suggestions once the photo has uploaded. Kept apart
 * from photo-suggestions.tsx so Today's meal camera does not ship the suggestions UI.
 */
const AUTO_KEY = (mealId: string) => `daylog:suggest:${mealId}`;

export function requestAutoSuggest(mealId: string): void {
  try {
    sessionStorage.setItem(AUTO_KEY(mealId), "1");
  } catch {
    // No session storage: the button still works.
  }
}

export function takeAutoSuggest(mealId: string): boolean {
  try {
    const set = sessionStorage.getItem(AUTO_KEY(mealId)) === "1";
    if (set) sessionStorage.removeItem(AUTO_KEY(mealId));
    return set;
  } catch {
    return false;
  }
}
