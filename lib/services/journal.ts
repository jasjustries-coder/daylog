import "server-only";

import { moodEnergySchema, noteBodySchema, noteSchema, NOTE_ENTITY_TYPES, reflectionSchema } from "@/lib/schemas/daily";
import type { NoteEntityType } from "@/lib/schemas/daily";
import { reflectionIsEmpty } from "@/lib/journal";
import { idSchema } from "@/lib/schemas/settings";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import type { Day } from "./days";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/** Reflection, mood/energy, close/reopen and notes (FR-JRNL-1/2/3, FR-DAY-3). */
export type Note = Tables<"notes">;

async function updateDay(ctx: ServiceContext, dayId: unknown, patch: Partial<Day>): Promise<Result<Day>> {
  const idParsed = idSchema.safeParse(dayId);
  if (!idParsed.success) return fail("Unknown day");
  const { data, error } = await ctx.db
    .from("days")
    .update(patch)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the day.");
  if (!data) return fail("That day no longer exists.");
  return ok(data);
}

export async function saveReflection(ctx: ServiceContext, dayId: unknown, input: unknown): Promise<Result<Day>> {
  const parsed = reflectionSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  return updateDay(ctx, dayId, parsed.data);
}

/** Mood and/or energy 1–5 (FR-JRNL-2); null clears a value. */
export async function setMoodEnergy(ctx: ServiceContext, dayId: unknown, input: unknown): Promise<Result<Day>> {
  const parsed = moodEnergySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const patch: Partial<Day> = {};
  if (parsed.data.mood !== undefined) patch.mood = parsed.data.mood;
  if (parsed.data.energy !== undefined) patch.energy = parsed.data.energy;
  return updateDay(ctx, dayId, patch);
}

/** "Close day" (FR-DAY-3). Tells the caller whether the reflection is still empty, so it can route to /reflect. */
export async function closeDay(ctx: ServiceContext, dayId: unknown): Promise<Result<{ reflectionEmpty: boolean }>> {
  const result = await updateDay(ctx, dayId, { status: "closed", closed_at: new Date().toISOString() });
  if (!result.ok) return result;
  return ok({ reflectionEmpty: reflectionIsEmpty(result.data) });
}

/** Undo of "Close day". The day goes back to in progress. */
export async function reopenDay(ctx: ServiceContext, dayId: unknown): Promise<Result<Day>> {
  return updateDay(ctx, dayId, { status: "in_progress", closed_at: null });
}

// ---------------------------------------------------------------- notes

export async function listNotes(ctx: ServiceContext, entityType: NoteEntityType, entityIds: string[]): Promise<Note[]> {
  if (!NOTE_ENTITY_TYPES.includes(entityType)) throw new ServiceError("Unknown note type");
  // Ids travel in the query string, so long lists go in chunks to stay under URL limits.
  const chunks: string[][] = [];
  for (let i = 0; i < entityIds.length; i += 100) chunks.push(entityIds.slice(i, i + 100));
  const results = await Promise.all(
    chunks.map((ids) =>
      ctx.db
        .from("notes")
        .select("*")
        .eq("user_id", ctx.userId)
        .eq("entity_type", entityType)
        .in("entity_id", ids)
        .is("deleted_at", null),
    ),
  );
  const notes: Note[] = [];
  for (const { data, error } of results) {
    if (error) throw new ServiceError("Could not load notes", error.code);
    notes.push(...(data ?? []));
  }
  return notes.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

const ENTITY_TABLE = { day: "days", task: "tasks", workout: "workouts", meal: "meals" } as const;

export async function createNote(ctx: ServiceContext, input: unknown): Promise<Result<Note>> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  // notes.entity_id has no foreign key, so check the owner has the entity.
  const owner = await ctx.db
    .from(ENTITY_TABLE[parsed.data.entity_type])
    .select("id")
    .eq("id", parsed.data.entity_id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (owner.error) return dbFail(owner.error);
  if (!owner.data) return fail("That item no longer exists.");
  const { data, error } = await ctx.db
    .from("notes")
    .insert({ ...parsed.data, user_id: ctx.userId })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the note.");
  return ok(data);
}

export async function updateNote(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<Note>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown note");
  const parsed = noteBodySchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("notes")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the note.");
  if (!data) return fail("That note no longer exists.");
  return ok(data);
}

async function setDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown note");
  const { data, error } = await ctx.db
    .from("notes")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That note no longer exists.");
  return ok({ id: data.id });
}

export const softDeleteNote = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, true);
export const restoreNote = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, false);
