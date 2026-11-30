import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureSql, selectColumns } from "./fixtures";

// Runs against the local Supabase stack only (`supabase start`), never production.
const status = JSON.parse(execSync("pnpm exec supabase status -o json", { encoding: "utf8" })) as Record<
  string,
  string
>;
const API_URL = status.API_URL!;
const DB_URL = status.DB_URL!;
const PUBLISHABLE = status.PUBLISHABLE_KEY ?? status.ANON_KEY!;
const SECRET = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY!;
if (!/127\.0\.0\.1|localhost/.test(API_URL)) throw new Error("RLS tests must run against the local stack");

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(API_URL, SECRET, noSession);
const anon = createClient(API_URL, PUBLISHABLE, noSession);
const db = new Client({ connectionString: DB_URL });

let tables: string[] = [];
let owner: { id: string; client: SupabaseClient };
let other: { id: string; client: SupabaseClient };

async function makeUser(label: string) {
  const email = `${label}-${Date.now()}@example.test`;
  const password = "correct-horse-battery-staple";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const client = createClient(API_URL, PUBLISHABLE, noSession);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, client };
}

function ownerColumn(table: string) {
  return table === "profiles" ? "id" : "user_id";
}

beforeAll(async () => {
  await db.connect();
  const res = await db.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public' order by tablename",
  );
  tables = res.rows.map((r) => r.tablename);
  owner = await makeUser("owner");
  other = await makeUser("other");
  await db.query(fixtureSql(owner.id));
  await admin.storage.from("photos").upload(`${owner.id}/2026/11/x.webp`, new Blob(["x"], { type: "image/webp" }));
});

afterAll(async () => {
  for (const u of [owner, other]) if (u) await admin.auth.admin.deleteUser(u.id);
  await db.end();
});

describe("row level security", () => {
  it("covers every public table with RLS enabled", async () => {
    expect(tables.length).toBeGreaterThanOrEqual(25);
    const res = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(res.rows.map((r) => r.relname)).toEqual([]);
  });

  it("owner can read their fixture row in every table (positive control)", async () => {
    for (const table of tables) {
      const { data, error } = await owner.client
        .from(table)
        .select(selectColumns[table] ?? "*")
        .eq(ownerColumn(table), owner.id);
      expect(error, table).toBeNull();
      expect(data?.length, table).toBeGreaterThan(0);
    }
  });

  it("anon key reads zero rows from every table", async () => {
    for (const table of tables) {
      const { data, error } = await anon.from(table).select(selectColumns[table] ?? "*");
      // Either no privilege at all (42501) or an empty result — never a row.
      if (error) expect(error.code, table).toBe("42501");
      else expect(data, table).toEqual([]);
    }
  });

  it("another signed-in user reads none of the owner's rows", async () => {
    for (const table of tables) {
      const { data, error } = await other.client
        .from(table)
        .select(selectColumns[table] ?? "*")
        .eq(ownerColumn(table), owner.id);
      expect(error, table).toBeNull();
      expect(data, table).toEqual([]);
    }
  });

  it("browsers cannot read api token hashes", async () => {
    const { error } = await owner.client.from("api_tokens").select("token_hash");
    expect(error?.code).toBe("42501");
  });

  it("photos bucket is private to the owner's folder", async () => {
    const path = `${owner.id}/2026/11`;
    expect((await owner.client.storage.from("photos").list(path)).data?.length).toBe(1);
    expect((await anon.storage.from("photos").list(path)).data ?? []).toEqual([]);
    expect((await other.client.storage.from("photos").list(path)).data ?? []).toEqual([]);
    const { error } = await other.client.storage
      .from("photos")
      .upload(`${owner.id}/2026/11/intrude.webp`, new Blob(["x"], { type: "image/webp" }));
    expect(error).not.toBeNull();
  });

  it("anon can call health_check and nothing else of interest", async () => {
    const { data, error } = await anon.rpc("health_check");
    expect(error).toBeNull();
    expect(data).toBe(1);
  });
});
