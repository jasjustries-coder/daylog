import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOwnerEmail } from "@/lib/auth";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

export type Db = SupabaseClient<Database>;

/** Who a service call runs for. UI calls use the cookie session; agents (Phase 3) build one from a token. */
export type ServiceContext = { db: Db; userId: string };

/** Context for the signed-in owner. Reads cookies, so call it inside a Suspense boundary or a server action. */
export async function getUserContext(): Promise<ServiceContext> {
  // Session reads compare token expiry with the current time, so they must run at request time only.
  await connection();
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  // Second lock beside proxy.ts: only the owner gets a service context (it can mint agent tokens).
  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  if (!isOwnerEmail(email, process.env.OWNER_EMAIL)) redirect("/login");
  return { db, userId };
}

/** Context for a route handler: null (→ 401) instead of a redirect when there is no owner session. */
export async function getRouteUserContext(): Promise<ServiceContext | null> {
  await connection();
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const userId = data?.claims?.sub;
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  if (!userId || !isOwnerEmail(email, process.env.OWNER_EMAIL)) return null;
  return { db, userId };
}
