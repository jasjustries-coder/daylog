/**
 * Custom tracker helpers (FR-HAB-3). Pure. A tracker value is stored in one of three columns depending on the
 * tracker type: number/scale/duration → value_num, yes_no → value_bool, text → value_text.
 */

export const TRACKER_TYPES = ["number", "yes_no", "scale_1_5", "text", "duration"] as const;
export type TrackerType = (typeof TRACKER_TYPES)[number];

export const TRACKER_TYPE_LABEL: Record<TrackerType, string> = {
  number: "Number",
  yes_no: "Yes / no",
  scale_1_5: "Scale 1–5",
  text: "Text",
  duration: "Duration (minutes)",
};

export type TrackerColumns = { value_num: number | null; value_bool: boolean | null; value_text: string | null };
/** What a caller passes: a number, boolean or string (as the type requires), or null to clear. */
export type TrackerInputValue = number | boolean | string | null;

export const TRACKER_TEXT_MAX = 500;
const NUMBER_LIMIT = 1_000_000_000;

function toNumber(value: TrackerInputValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Validates a value for a tracker type and maps it to the storage columns. `null` (or "") clears the value. */
export function toTrackerColumns(
  type: TrackerType,
  value: TrackerInputValue,
): { ok: true; columns: TrackerColumns | null } | { ok: false; error: string } {
  if (value === null || (typeof value === "string" && value.trim() === "")) return { ok: true, columns: null };
  const empty: TrackerColumns = { value_num: null, value_bool: null, value_text: null };
  switch (type) {
    case "yes_no": {
      const b =
        typeof value === "boolean" ? value : value === "yes" || value === "true" ? true : value === "no" ? false : null;
      if (b === null) return { ok: false, error: "Choose yes or no" };
      return { ok: true, columns: { ...empty, value_bool: b } };
    }
    case "scale_1_5": {
      const n = toNumber(value);
      if (n === null || !Number.isInteger(n) || n < 1 || n > 5) return { ok: false, error: "Pick 1 to 5" };
      return { ok: true, columns: { ...empty, value_num: n } };
    }
    case "duration": {
      const n = toNumber(value);
      if (n === null || !Number.isInteger(n) || n < 0 || n > 1440)
        return { ok: false, error: "Enter whole minutes, 0–1440" };
      return { ok: true, columns: { ...empty, value_num: n } };
    }
    case "number": {
      const n = toNumber(value);
      if (n === null || Math.abs(n) > NUMBER_LIMIT) return { ok: false, error: "Enter a number" };
      return { ok: true, columns: { ...empty, value_num: Math.round(n * 1000) / 1000 } };
    }
    case "text": {
      if (typeof value !== "string") return { ok: false, error: "Enter some text" };
      const text = value.trim();
      if (text.length > TRACKER_TEXT_MAX) return { ok: false, error: `Keep it under ${TRACKER_TEXT_MAX} characters` };
      return { ok: true, columns: { ...empty, value_text: text } };
    }
  }
}

/** Stored columns → the value a UI or agent works with (null when unset). */
export function fromTrackerColumns(
  type: TrackerType,
  row: Partial<TrackerColumns> | null | undefined,
): number | boolean | string | null {
  if (!row) return null;
  if (type === "yes_no") return row.value_bool ?? null;
  if (type === "text") return row.value_text ?? null;
  return row.value_num === null || row.value_num === undefined ? null : Number(row.value_num);
}

/** Human-readable value: "Yes", "3/5", "45 min", "1 h 05 min", "2.5 L", or "–" when unset. */
export function formatTrackerValue(type: TrackerType, value: number | boolean | string | null, unit?: string | null) {
  if (value === null || value === "") return "–";
  switch (type) {
    case "yes_no":
      return value ? "Yes" : "No";
    case "scale_1_5":
      return `${value}/5`;
    case "duration": {
      const m = Number(value);
      if (m < 60) return `${m} min`;
      return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
    }
    case "number":
      return unit ? `${value} ${unit}` : String(value);
    case "text":
      return String(value);
  }
}
