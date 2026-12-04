import "server-only";

import type { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@/lib/supabase/database.types";
import { trackerSchema } from "@/lib/schemas/journal";
import { categorySchema, exerciseSchema, foodSchema, habitSchema, idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Libraries (FR-SET-2): categories, exercises, My Foods, habits, custom trackers, spend categories (FR-SPEND-2).
 * Same shape for each: list, create, update, soft delete (sets deleted_at) and restore (the undo of a delete).
 * Feature slices reuse `list*` for pickers.
 */
type LibraryTable = "categories" | "exercises" | "foods" | "habits" | "trackers" | "spend_categories";

export type Category = Tables<"categories">;
export type Exercise = Tables<"exercises">;
export type Food = Tables<"foods">;
export type Habit = Tables<"habits">;
export type Tracker = Tables<"trackers">;
export type SpendCategory = Tables<"spend_categories">;

type Order = { column: string; ascending: boolean }[];

function library<Row extends { id: string }>(table: LibraryTable, schema: z.ZodType, order: Order) {
  // One narrow cast: the generic table name defeats supabase-js inference; inputs are Zod-validated
  // and outputs are typed by the caller-facing Row type.
  const from = (ctx: ServiceContext) => (ctx.db as unknown as SupabaseClient).from(table);

  async function list(ctx: ServiceContext): Promise<Row[]> {
    let q = from(ctx).select("*").eq("user_id", ctx.userId).is("deleted_at", null);
    for (const o of order) q = q.order(o.column, { ascending: o.ascending });
    const { data, error } = await q;
    if (error) throw new ServiceError(`Could not load ${table}`, error.code);
    return (data ?? []) as Row[];
  }

  async function create(ctx: ServiceContext, input: unknown): Promise<Result<Row>> {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const { data, error } = await from(ctx)
      .insert({ ...(parsed.data as object), user_id: ctx.userId })
      .select("*")
      .single();
    if (error || !data) return dbFail(error, "Could not save.");
    return ok(data as Row);
  }

  async function update(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<Row>> {
    const idParsed = idSchema.safeParse(id);
    if (!idParsed.success) return fail("Unknown item");
    const parsed = schema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const { data, error } = await from(ctx)
      .update(parsed.data as object)
      .eq("id", idParsed.data)
      .eq("user_id", ctx.userId)
      .is("deleted_at", null)
      .select("*")
      .maybeSingle();
    if (error) return dbFail(error, "Could not save.");
    if (!data) return fail("That item no longer exists.");
    return ok(data as Row);
  }

  async function setDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
    const idParsed = idSchema.safeParse(id);
    if (!idParsed.success) return fail("Unknown item");
    const { data, error } = await from(ctx)
      .update({ deleted_at: deleted ? new Date().toISOString() : null })
      .eq("id", idParsed.data)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();
    if (error) return dbFail(error);
    if (!data) return fail("That item no longer exists.");
    return ok({ id: idParsed.data });
  }

  return {
    list,
    create,
    update,
    softDelete: (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, true),
    restore: (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, false),
  };
}

export const categories = library<Category>("categories", categorySchema, [
  { column: "sort_order", ascending: true },
  { column: "name", ascending: true },
]);

export const exercises = library<Exercise>("exercises", exerciseSchema, [
  { column: "type", ascending: true },
  { column: "name", ascending: true },
]);

export const foods = library<Food>("foods", foodSchema, [
  { column: "use_count", ascending: false },
  { column: "name", ascending: true },
]);

export const habits = library<Habit>("habits", habitSchema, [
  { column: "active", ascending: false },
  { column: "name", ascending: true },
]);

/** Custom trackers (FR-HAB-3): values live in tracker_values, see lib/services/trackers.ts. */
export const trackers = library<Tracker>("trackers", trackerSchema, [
  { column: "active", ascending: false },
  { column: "created_at", ascending: true },
]);

/** Spend categories (FR-SPEND-2): same name + colour shape as task categories. */
export const spendCategories = library<SpendCategory>("spend_categories", categorySchema, [
  { column: "sort_order", ascending: true },
  { column: "name", ascending: true },
]);

export type LibraryName = LibraryTable;
