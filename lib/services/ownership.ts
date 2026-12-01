import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ServiceContext } from "./context";
import { ServiceError } from "./result";

/**
 * True when `id` is a row of `table` owned by the caller. Services check referenced ids with it, because agent
 * calls run with the service-role client where RLS does not catch a foreign id.
 */
export async function ownsRow(
  ctx: ServiceContext,
  table: "days" | "categories" | "exercises" | "tasks",
  id: string,
): Promise<boolean> {
  const { data, error } = await (ctx.db as unknown as SupabaseClient)
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error) throw new ServiceError("Could not check ownership", error.code);
  return !!data;
}
