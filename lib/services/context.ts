import "server-only";

import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

export type Db = SupabaseClient<Database>;

/** Who a service call runs for. UI calls use the cookie session; agents (Phase 3) build one from a token. */
export type ServiceContext = { db: Db; userId: string };

/** Context for the signed-in owner. Reads cookies, so call it inside a Suspense boundary or a server action. */
export async function getUserContext(): Promise<ServiceContext> {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  return { db, userId };
}
