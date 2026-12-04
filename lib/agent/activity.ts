/** Wording for Settings → Agent activity (FR-AGT-6). Pure. */

const NOUN: Record<string, [string, string]> = {
  days: ["day", "days"],
  tasks: ["task", "tasks"],
  time_entries: ["time entry", "time entries"],
  workouts: ["workout", "workouts"],
  workout_sets: ["set", "sets"],
  exercises: ["exercise", "exercises"],
  meals: ["meal", "meals"],
  meal_items: ["meal item", "meal items"],
  foods: ["food", "foods"],
  day_metrics: ["body metrics entry", "body metrics entries"],
  notes: ["note", "notes"],
  photos: ["photo", "photos"],
  tracker_values: ["tracker value", "tracker values"],
  spends: ["spend", "spends"],
};

const VERB = { create: "Added", update: "Changed", delete: "Deleted" } as const;

export function toolLabel(tool: string): string {
  const words = tool.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Added 1 meal, 2 meal items · Changed 1 day". Empty when nothing changed. */
export function describeAffected(rows: readonly { table: string; op: "create" | "update" | "delete" }[]): string {
  const parts: string[] = [];
  for (const op of ["create", "update", "delete"] as const) {
    const counts = new Map<string, number>();
    for (const r of rows) if (r.op === op) counts.set(r.table, (counts.get(r.table) ?? 0) + 1);
    if (counts.size === 0) continue;
    const nouns = [...counts].map(([table, n]) => {
      const [one, many] = NOUN[table] ?? [table, table];
      return `${n} ${n === 1 ? one : many}`;
    });
    parts.push(`${VERB[op]} ${nouns.join(", ")}`);
  }
  return parts.join(" · ");
}

/** "Undo" for creates/updates, "Restore" when the call only deleted rows. */
export function undoLabel(rows: readonly { op: "create" | "update" | "delete" }[]): "Undo" | "Restore" {
  return rows.length > 0 && rows.every((r) => r.op === "delete") ? "Restore" : "Undo";
}

/** "1 Dec 2026, 14:05" in the owner's time zone, 24-hour; "—" for null. */
export function formatDateTime24(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}
