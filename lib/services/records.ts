import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { isIsoDate } from "@/lib/day";
import {
  bestRecords,
  detectPrEvents,
  prKindsBySet,
  type ExerciseRecord,
  type PrEvent,
  type PrKind,
  type PrSet,
} from "@/lib/prs";
import { idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Personal records (FR-GYM-7), computed from logged strength sets on every read, so editing or deleting a
 * set re-ranks them. Planned and deleted workouts are ignored. Rules live in lib/prs.ts.
 */

export type PrTimelineEvent = PrEvent & { exercise_name: string };
export type ExerciseRecordWithName = ExerciseRecord & { exercise_name: string };

const PAGE = 1000;

type SetRow = {
  id: string;
  exercise_id: string;
  workout_id: string;
  reps: number | null;
  weight_kg: number | null;
  created_at: string;
  workouts: { days: { date: string } | null } | null;
};

/** Strength sets with a load, oldest first (by the workout's day, then when logged). Paged past 1000 rows. */
async function loadLoadedSets(ctx: ServiceContext, opts: { exerciseIds?: string[]; to?: string } = {}) {
  const rows: (PrSet & { created_at: string })[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = ctx.db
      .from("workout_sets")
      .select("id, exercise_id, workout_id, reps, weight_kg, created_at, workouts!inner(days!inner(date))")
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .gt("weight_kg", 0)
      .gte("reps", 1)
      .is("workouts.deleted_at", null)
      .eq("workouts.is_planned", false);
    if (opts.exerciseIds) q = q.in("exercise_id", opts.exerciseIds);
    if (opts.to) q = q.lte("workouts.days.date", opts.to);
    const { data, error } = await q.order("created_at", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new ServiceError("Could not load your sets", error.code);
    for (const r of (data ?? []) as unknown as SetRow[]) {
      const date = r.workouts?.days?.date;
      if (!date) continue;
      rows.push({
        id: r.id,
        exercise_id: r.exercise_id,
        workout_id: r.workout_id,
        date,
        reps: r.reps == null ? null : Number(r.reps),
        weight_kg: r.weight_kg == null ? null : Number(r.weight_kg),
        created_at: r.created_at,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  rows.sort((a, b) => (a.date === b.date ? a.created_at.localeCompare(b.created_at) : a.date.localeCompare(b.date)));
  return rows;
}

async function exerciseNames(ctx: ServiceContext, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await ctx.db.from("exercises").select("id, name").eq("user_id", ctx.userId).in("id", ids);
  if (error) throw new ServiceError("Could not load exercises", error.code);
  return new Map((data ?? []).map((e) => [e.id, e.name]));
}

const rangeSchema = z
  .object({
    from: z.string().refine(isIsoDate, "Use a YYYY-MM-DD date").optional(),
    to: z.string().refine(isIsoDate, "Use a YYYY-MM-DD date").optional(),
  })
  .refine((r) => !r.from || !r.to || r.from <= r.to, { message: "`from` must be on or before `to`", path: ["to"] });

/**
 * Dated PR events (heaviest weight and best estimated 1RM, Epley) between `from` and `to` (inclusive Daylog
 * dates; both optional), oldest first. Earlier history is still read so each event is a real record.
 */
export async function listPersonalRecords(
  ctx: ServiceContext,
  range: { from?: string; to?: string } = {},
): Promise<Result<PrTimelineEvent[]>> {
  const parsed = rangeSchema.safeParse(range ?? {});
  if (!parsed.success) return fromZodError(parsed.error);
  const { from, to } = parsed.data;
  const sets = await loadLoadedSets(ctx, { to });
  const events = detectPrEvents(sets).filter((e) => !from || e.date >= from);
  const names = await exerciseNames(ctx, [...new Set(events.map((e) => e.exercise_id))]);
  return ok(events.map((e) => ({ ...e, exercise_name: names.get(e.exercise_id) ?? "Exercise" })));
}

/** Best weight and best estimated 1RM per exercise, for every exercise with a loaded set. */
export async function listExerciseRecords(ctx: ServiceContext): Promise<ExerciseRecordWithName[]> {
  const sets = await loadLoadedSets(ctx);
  const records = [...bestRecords(sets).values()];
  const names = await exerciseNames(
    ctx,
    records.map((r) => r.exercise_id),
  );
  return records
    .filter((r) => names.has(r.exercise_id))
    .map((r) => ({ ...r, exercise_name: names.get(r.exercise_id)! }))
    .sort((a, b) => a.exercise_name.localeCompare(b.exercise_name));
}

/** For the workout screen: PR kinds per set (badges) and the current records of the given exercises. */
export async function getWorkoutRecords(
  ctx: ServiceContext,
  exerciseIds: string[],
): Promise<{ prsBySet: Record<string, PrKind[]>; records: Record<string, ExerciseRecord> }> {
  const ids = exerciseIds.filter((id) => idSchema.safeParse(id).success);
  if (ids.length === 0) return { prsBySet: {}, records: {} };
  const sets = await loadLoadedSets(ctx, { exerciseIds: ids });
  return {
    prsBySet: Object.fromEntries(prKindsBySet(detectPrEvents(sets))),
    records: Object.fromEntries(bestRecords(sets)),
  };
}

/** Which records a just-saved set broke (empty when none, or when it is not a loaded strength set). */
export async function prKindsForSet(ctx: ServiceContext, setId: string, exerciseId: string): Promise<PrKind[]> {
  const sets = await loadLoadedSets(ctx, { exerciseIds: [exerciseId] });
  return detectPrEvents(sets)
    .filter((e) => e.set_id === setId)
    .map((e) => e.kind);
}
