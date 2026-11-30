import "server-only";

import { todayFor } from "@/lib/day";
import type { Tables } from "@/lib/supabase/database.types";
import { parseScoreWeights, profileSchema, type ScoreWeights } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { dbFail, fromZodError, ok, ServiceError, type Result } from "./result";

export type Profile = Omit<Tables<"profiles">, "score_weights"> & { score_weights: ScoreWeights };

function toProfile(row: Tables<"profiles">): Profile {
  return { ...row, score_weights: parseScoreWeights(row.score_weights) };
}

export async function getProfile(ctx: ServiceContext): Promise<Profile> {
  const { data, error } = await ctx.db.from("profiles").select("*").eq("id", ctx.userId).single();
  if (error || !data) throw new ServiceError("Profile not found", error?.code);
  return toProfile(data);
}

export async function updateProfile(ctx: ServiceContext, input: unknown): Promise<Result<Profile>> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db.from("profiles").update(parsed.data).eq("id", ctx.userId).select("*").single();
  if (error || !data) return dbFail(error, "Could not save your profile.");
  const profile = toProfile(data);
  // New weights or targets apply to today's score right away; past days keep their stored score.
  const today = await ctx.db
    .from("days")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("date", todayFor(profile))
    .maybeSingle();
  if (today.data) await ctx.db.rpc("recompute_day_score", { p_day_id: today.data.id });
  return ok(profile);
}
