import "server-only";

import { addDays, todayFor } from "@/lib/day";
import { ruleAppliesOn } from "@/lib/recurrence";
import { recurringRuleSchema } from "@/lib/schemas/planning";
import { idSchema } from "@/lib/schemas/settings";
import type { Tables } from "@/lib/supabase/database.types";
import type { ServiceContext } from "./context";
import { getDay } from "./days";
import { getProfile } from "./profile";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Recurring task rules (FR-PLAN-6). `ensure_day` (SQL) turns active rules into tasks when a day is created.
 * A rule saved after tomorrow's plan already exists is added to that plan here, once.
 */
export type RecurringRule = Tables<"recurring_rules">;

export async function listRules(ctx: ServiceContext): Promise<RecurringRule[]> {
  const { data, error } = await ctx.db
    .from("recurring_rules")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("active", { ascending: false })
    .order("planned_start", { ascending: true, nullsFirst: false })
    .order("title", { ascending: true });
  if (error) throw new ServiceError("Could not load recurring tasks", error.code);
  return data ?? [];
}

/**
 * Adds the rule's task to tomorrow when tomorrow's day row already exists (it was opened before the rule was
 * saved), the weekday matches and the day has never had a task from this rule (a deleted one counts, so a
 * task the owner removed does not come back).
 */
async function applyToTomorrow(ctx: ServiceContext, rule: RecurringRule): Promise<void> {
  if (!rule.active || rule.deleted_at) return;
  const profile = await getProfile(ctx);
  const tomorrow = addDays(todayFor(profile), 1);
  if (!ruleAppliesOn(rule.days_of_week, tomorrow)) return;
  const day = await getDay(ctx, tomorrow);
  if (!day || day.status === "closed") return;
  const existing = await ctx.db
    .from("tasks")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("day_id", day.id)
    .eq("recurring_rule_id", rule.id)
    .limit(1);
  if (existing.error) throw new ServiceError("Could not check tomorrow's plan", existing.error.code);
  if ((existing.data ?? []).length > 0) return;
  const { error } = await ctx.db.from("tasks").insert({
    user_id: ctx.userId,
    day_id: day.id,
    title: rule.title,
    category_id: rule.category_id,
    est_minutes: rule.est_minutes,
    planned_start: rule.planned_start,
    recurring_rule_id: rule.id,
  });
  if (error) throw new ServiceError("Could not add the task to tomorrow", error.code);
}

export async function createRule(ctx: ServiceContext, input: unknown): Promise<Result<RecurringRule>> {
  const parsed = recurringRuleSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("recurring_rules")
    .insert({ ...parsed.data, user_id: ctx.userId })
    .select("*")
    .single();
  if (error || !data) return dbFail(error, "Could not save the recurring task.");
  await applyToTomorrow(ctx, data);
  return ok(data);
}

export async function updateRule(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<RecurringRule>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown recurring task");
  const parsed = recurringRuleSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("recurring_rules")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the recurring task.");
  if (!data) return fail("That recurring task no longer exists.");
  await applyToTomorrow(ctx, data);
  return ok(data);
}

async function setDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown recurring task");
  const { data, error } = await ctx.db
    .from("recurring_rules")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That recurring task no longer exists.");
  return ok({ id: data.id });
}

/** Soft delete: future days stop getting the task; tasks already created stay. */
export const softDeleteRule = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, true);
export const restoreRule = (ctx: ServiceContext, id: unknown) => setDeleted(ctx, id, false);
