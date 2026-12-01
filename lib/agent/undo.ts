import type { AuditTable } from "./registry";

/**
 * Undo of agent writes (FR-AGT-6), pure parts. Each audit row stores the rows a call touched, in order:
 * creates are undone by a soft delete, updates by restoring the previous values, soft deletes by clearing
 * deleted_at. Creates and updates can be undone for 7 days; a call that only deleted rows for 30 days.
 */
export type AuditOp = "create" | "update" | "delete";
export type AuditEntry = { table: AuditTable; id: string; op: AuditOp; before?: Record<string, unknown> | null };
export type AuditUndo = { entries: AuditEntry[] };

export const CHANGE_UNDO_DAYS = 7;
export const DELETE_RESTORE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Columns never written back: identity, bookkeeping, generated columns and the trigger-maintained score. */
const NOT_RESTORED = new Set(["id", "user_id", "created_at", "updated_at", "search", "score"]);

export function parseUndo(value: unknown): AuditUndo | null {
  if (!value || typeof value !== "object" || !Array.isArray((value as AuditUndo).entries)) return null;
  const entries = (value as AuditUndo).entries.filter(
    (e) =>
      e && typeof e.table === "string" && typeof e.id === "string" && ["create", "update", "delete"].includes(e.op),
  );
  return { entries };
}

export function undoDeadline(createdAt: string | Date, entries: readonly AuditEntry[]): Date {
  const onlyDeletes = entries.length > 0 && entries.every((e) => e.op === "delete");
  const days = onlyDeletes ? DELETE_RESTORE_DAYS : CHANGE_UNDO_DAYS;
  return new Date(new Date(createdAt).getTime() + days * DAY_MS);
}

export type UndoCheck = { ok: true } | { ok: false; reason: string };

export function canUndo(
  row: { created_at: string; undone_at: string | null; undo: unknown },
  now: Date = new Date(),
): UndoCheck {
  if (row.undone_at) return { ok: false, reason: "Already undone." };
  const undo = parseUndo(row.undo);
  if (!undo || undo.entries.length === 0) return { ok: false, reason: "Nothing to undo." };
  if (now.getTime() > undoDeadline(row.created_at, undo.entries).getTime()) {
    return { ok: false, reason: "Too old to undo." };
  }
  return { ok: true };
}

export function restorePatch(before: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(before).filter(([k]) => !NOT_RESTORED.has(k)));
}

export type UndoStep = { table: AuditTable; id: string; patch: Record<string, unknown> };

/** The writes that reverse a call, last change first. */
export function undoSteps(entries: readonly AuditEntry[], now: Date = new Date()): UndoStep[] {
  const steps: UndoStep[] = [];
  for (const e of [...entries].reverse()) {
    if (e.op === "create") steps.push({ table: e.table, id: e.id, patch: { deleted_at: now.toISOString() } });
    else if (e.op === "delete") steps.push({ table: e.table, id: e.id, patch: { deleted_at: null } });
    else if (e.before) steps.push({ table: e.table, id: e.id, patch: restorePatch(e.before) });
  }
  return steps;
}
