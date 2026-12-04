import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

// Runs against the local Supabase stack only (`supabase start`), never production.
const status = JSON.parse(execSync("pnpm exec supabase status -o json", { encoding: "utf8" })) as Record<
  string,
  string
>;
export const API_URL = status.API_URL!;
export const DB_URL = status.DB_URL!;
export const PUBLISHABLE = status.PUBLISHABLE_KEY ?? status.ANON_KEY!;
export const SECRET = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY!;
if (!/127\.0\.0\.1|localhost/.test(API_URL)) throw new Error("RLS tests must run against the local stack");

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient<Database>(API_URL, SECRET, noSession);
export const anon = createClient<Database>(API_URL, PUBLISHABLE, noSession);

export type TestUser = { id: string; client: SupabaseClient<Database> };

export async function makeUser(label: string): Promise<TestUser> {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const password = "correct-horse-battery-staple";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const client = createClient<Database>(API_URL, PUBLISHABLE, noSession);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, client };
}

export async function deleteUsers(...users: (TestUser | undefined)[]) {
  for (const u of users) {
    if (!u) continue;
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) throw error;
  }
}
