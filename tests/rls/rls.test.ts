import { type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureSql, selectColumns } from "./fixtures";
import { admin, anon as typedAnon, DB_URL, deleteUsers, makeUser, type TestUser } from "./local";

const db = new Client({ connectionString: DB_URL });
const anon = typedAnon as unknown as SupabaseClient;

let tables: string[] = [];
// Untyped clients so the test can iterate over table names discovered at runtime.
let owner: { id: string; client: SupabaseClient };
let other: { id: string; client: SupabaseClient };

function untyped(user: TestUser) {
  return { id: user.id, client: user.client as unknown as SupabaseClient };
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
  owner = untyped(await makeUser("owner"));
  other = untyped(await makeUser("other"));
  await db.query(fixtureSql(owner.id));
  await admin.storage.from("photos").upload(`${owner.id}/2026/11/x.webp`, new Blob(["x"], { type: "image/webp" }));
});

afterAll(async () => {
  await deleteUsers(owner, other);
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

  it("daily_summary view returns nothing to anon or another user", async () => {
    const mine = await owner.client.from("daily_summary").select("day_id").eq("user_id", owner.id);
    expect(mine.error).toBeNull();
    expect(mine.data?.length).toBeGreaterThan(0);
    const fromAnon = await anon.from("daily_summary").select("*");
    if (fromAnon.error) expect(fromAnon.error.code).toBe("42501");
    else expect(fromAnon.data).toEqual([]);
    const fromOther = await other.client.from("daily_summary").select("*").eq("user_id", owner.id);
    expect(fromOther.error).toBeNull();
    expect(fromOther.data).toEqual([]);
  });

  it("photo suggestion budget: owner counts their own calls only (FR-FOOD-8)", async () => {
    const args = { p_user_id: owner.id, p_day: "2026-12-04", p_limit: 2 };
    const first = await owner.client.rpc("photo_ai_hit", args);
    expect(first.error).toBeNull();
    expect(first.data?.[0]).toEqual({ allowed: true, used: 1 });
    await owner.client.rpc("photo_ai_hit", args);
    const third = await owner.client.rpc("photo_ai_hit", args);
    expect(third.data?.[0]).toEqual({ allowed: false, used: 3 });
    // A new day starts a new count and drops the old row.
    const next = await owner.client.rpc("photo_ai_hit", { ...args, p_day: "2026-12-05" });
    expect(next.data?.[0]).toEqual({ allowed: true, used: 1 });
    const rows = await db.query("select day from private.photo_ai_usage where user_id = $1", [owner.id]);
    expect(rows.rows).toHaveLength(1);

    const fromOther = await other.client.rpc("photo_ai_hit", args);
    expect(fromOther.error?.code).toBe("42501");
    const fromAnon = await anon.rpc("photo_ai_hit", args);
    expect(fromAnon.error).not.toBeNull();
    expect((await owner.client.from("profiles").select("photo_ai_enabled").eq("id", owner.id)).data).toEqual([
      { photo_ai_enabled: true },
    ]);
  });

  it("anon cannot call ensure_day or recompute_day_score", async () => {
    const ensure = await anon.rpc("ensure_day", { p_date: "2026-12-01" });
    expect(ensure.error).not.toBeNull();
    const recompute = await anon.rpc("recompute_day_score", { p_day_id: owner.id });
    expect(recompute.error).not.toBeNull();
  });

  it("another user cannot recompute or read the owner's day", async () => {
    const day = await db.query<{ id: string }>("select id from public.days where user_id = $1 limit 1", [owner.id]);
    const { data, error } = await other.client.rpc("recompute_day_score", { p_day_id: day.rows[0]!.id });
    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  it("History search and filters only return the caller's own rows", async () => {
    const mine = await owner.client.rpc("search_history", { p_user_id: owner.id, p_query: "PRD" });
    expect(mine.error).toBeNull();
    expect(mine.data?.length).toBeGreaterThan(0);

    // Another user passing the owner's id gets nothing: RLS still applies inside the functions.
    const search = await other.client.rpc("search_history", { p_user_id: owner.id, p_query: "PRD" });
    expect(search.error).toBeNull();
    expect(search.data).toEqual([]);
    const days = await other.client.rpc("history_filter_days", { p_user_id: owner.id });
    expect(days.error).toBeNull();
    expect(days.data).toEqual([]);

    const anonSearch = await anon.rpc("search_history", { p_user_id: owner.id, p_query: "PRD" });
    expect(anonSearch.error?.code).toBe("42501");
    const anonDays = await anon.rpc("history_filter_days", { p_user_id: owner.id });
    expect(anonDays.error?.code).toBe("42501");
  });

  it("add_water: owner adds atomically, never below 0; anon and another user are refused", async () => {
    const day = await db.query<{ id: string }>("select id from public.days where user_id = $1 limit 1", [owner.id]);
    const dayId = day.rows[0]!.id;
    const before = await db.query<{ water_ml: number | null }>(
      "select water_ml from public.day_metrics where day_id = $1",
      [dayId],
    );
    const start = before.rows[0]?.water_ml ?? 0;

    const added = await owner.client.rpc("add_water", { p_day_id: dayId, p_delta: 250 });
    expect(added.error).toBeNull();
    expect(added.data).toBe(start + 250);
    const floored = await owner.client.rpc("add_water", { p_day_id: dayId, p_delta: -5000 });
    expect(floored.data).toBe(0);

    const fromAnon = await anon.rpc("add_water", { p_day_id: dayId, p_delta: 250 });
    expect(fromAnon.error).not.toBeNull();
    const fromOther = await other.client.rpc("add_water", { p_day_id: dayId, p_delta: 250 });
    expect(fromOther.error).not.toBeNull();
    const after = await db.query<{ water_ml: number }>("select water_ml from public.day_metrics where day_id = $1", [
      dayId,
    ]);
    expect(after.rows[0]!.water_ml).toBe(0);
  });

  it("anon can call health_check and nothing else of interest", async () => {
    const { data, error } = await anon.rpc("health_check");
    expect(error).toBeNull();
    expect(data).toBe(1);
  });
});
