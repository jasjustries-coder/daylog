import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyIdMap, type Row } from "@/lib/data-import";
import { fixtureSql } from "./fixtures";
import { anon, DB_URL, deleteUsers, makeUser, type TestUser } from "./local";

// Data tools (FR-SET-3/4/5) against the local stack: usage_stats grants, and export → import through the real
// services with each user's own session client (so RLS applies exactly as in the app).
vi.mock("server-only", () => ({}));
const { exportAllData } = await import("@/lib/services/export");
const { importData } = await import("@/lib/services/import");
const { getUsage } = await import("@/lib/services/usage");

const db = new Client({ connectionString: DB_URL });
let source: TestUser;
let target: TestUser;

const ctx = (u: TestUser) => ({ db: u.client, userId: u.id });

async function liveCount(table: string, userId: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from public.${table} where user_id = $1 and deleted_at is null`,
    [userId],
  );
  return r.rows[0]!.n;
}

/** Fresh ids for every row, references rewritten, so another user can import the file. */
function withFreshIds(tables: Record<string, Row[]>): Record<string, Row[]> {
  const map = new Map<string, string>();
  for (const rows of Object.values(tables)) for (const r of rows) map.set(r.id, crypto.randomUUID());
  return applyIdMap(tables, map);
}

beforeAll(async () => {
  await db.connect();
  source = await makeUser("data-src");
  target = await makeUser("data-dst");
  await db.query(fixtureSql(source.id));
  await db.query(
    "update public.tasks set status = 'done', completed_at = now() where user_id = $1 and title = 'Write PRD'",
    [source.id],
  );
});

afterAll(async () => {
  await deleteUsers(source, target);
  await db.end();
});

describe("usage_stats (FR-SET-5)", () => {
  it("is not callable by anon", async () => {
    const { data, error } = await anon.rpc("usage_stats");
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it("returns only numbers for the signed-in owner", async () => {
    const usage = await getUsage(source.client);
    expect(usage.database.used).toBeGreaterThan(0);
    expect(usage.database.limit).toBe(500 * 1024 * 1024);
    expect(usage.storage.limit).toBe(1024 * 1024 * 1024);
    expect(usage.tables.find((t) => t.table === "tasks")?.rows).toBe(1);
    const raw = await source.client.rpc("usage_stats", { p_tables: false });
    expect(raw.error).toBeNull();
    expect((raw.data as { tables: unknown[] }).tables).toEqual([]);
  });

  it("refuses a non-owner role", async () => {
    await db.query("update public.profiles set role = 'viewer' where id = $1", [target.id]);
    const { error } = await target.client.rpc("usage_stats");
    expect(error?.code).toBe("42501");
    await db.query("update public.profiles set role = 'owner' where id = $1", [target.id]);
  });
});

describe("import_user_data (FR-SET-4)", () => {
  it("is not callable by anon", async () => {
    const { error } = await anon.rpc("import_user_data", { p_tables: {}, p_mode: "merge" });
    expect(error).not.toBeNull();
  });

  it("export carries the manifest and every table", async () => {
    const data = await exportAllData(ctx(source));
    expect(data.version).toBe(2);
    expect(data.schema_version).toMatch(/^\d{14}$/);
    expect(data.counts.spends).toBe(1);
    expect(data.tables.taggings).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain("token_hash");
  });

  it("merging another user's export never touches their rows (ids already taken → skipped)", async () => {
    const data = await exportAllData(ctx(source));
    const before = await db.query("select id, title, user_id from public.tasks where user_id = $1", [source.id]);
    const result = await importData(ctx(target), data, "merge");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.tables.tasks).toMatchObject({ total: 1, inserted: 0, skipped: 1 });
    const after = await db.query("select id, title, user_id from public.tasks where user_id = $1", [source.id]);
    expect(after.rows).toEqual(before.rows);
    expect(await liveCount("tasks", target.id)).toBe(0);
  });

  it("replace with another user's ids fails as a whole and changes nothing", async () => {
    const data = await exportAllData(ctx(source));
    const days = await liveCount("days", target.id);
    const cats = await liveCount("spend_categories", target.id);
    const result = await importData(ctx(target), data, "replace");
    expect(result.ok).toBe(false);
    expect(await liveCount("days", target.id)).toBe(days);
    expect(await liveCount("spend_categories", target.id)).toBe(cats);
    const src = await db.query(
      "select count(*)::int as n from public.tasks where user_id = $1 and deleted_at is null",
      [source.id],
    );
    expect(src.rows[0]!.n).toBe(1);
  });

  it("a direct RPC call cannot write rows for another user_id", async () => {
    const dayId = crypto.randomUUID();
    const { error } = await target.client.rpc("import_user_data", {
      p_tables: { days: [{ id: dayId, user_id: source.id, date: "2020-01-01" }] },
      p_mode: "merge",
    });
    expect(error).toBeNull();
    const row = await db.query<{ user_id: string }>("select user_id from public.days where id = $1", [dayId]);
    expect(row.rows[0]!.user_id).toBe(target.id);
    await db.query("delete from public.days where id = $1", [dayId]);
  });

  it("round trip: merge adds everything once, a second merge skips it all, scores are recomputed", async () => {
    const data = await exportAllData(ctx(source));
    const file = { ...data, tables: withFreshIds(data.tables as unknown as Record<string, Row[]>) };

    const first = await importData(ctx(target), file, "merge");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.tables.tasks).toMatchObject({ inserted: 1 });
    expect(first.data.tables.workout_sets).toMatchObject({ inserted: 1 });
    expect(first.data.tables.taggings).toMatchObject({ inserted: 1 });
    expect(first.data.tables.photos).toBeUndefined();
    expect(first.data.photosMissing).toHaveLength(1);
    expect(first.data.notRestored).toEqual(["api_tokens", "agent_audit_log"]);
    expect(first.data.rescored).toBeGreaterThanOrEqual(1);
    for (const t of ["tasks", "meals", "meal_items", "habit_logs", "tracker_values", "notes", "spends"]) {
      expect(await liveCount(t, target.id), t).toBe(1);
    }
    const day = await db.query<{ score: number | null }>(
      "select score from public.days where user_id = $1 and date = '2026-11-30'",
      [target.id],
    );
    expect(day.rows[0]!.score).not.toBeNull();

    const second = await importData(ctx(target), file, "merge");
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.data.inserted).toBe(0);
  });

  it("replace soft-deletes what is there and restores the file exactly", async () => {
    await db.query("insert into public.categories (user_id, name) values ($1, 'Only in target')", [target.id]);
    const data = await exportAllData(ctx(target));
    const tables = data.tables as unknown as Record<string, Row[]>;
    tables.tasks = tables.tasks!.map((t) => ({ ...t, title: "Restored title" }));
    tables.categories = tables.categories!.filter((c) => c.name !== "Only in target");
    tables.profiles = [{ ...tables.profiles![0]!, kcal_target: 1999, role: "viewer" }];

    const result = await importData(ctx(target), { ...data, tables }, "replace");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.updated).toBeGreaterThan(0);
    const extra = await db.query<{ deleted_at: string | null }>(
      "select deleted_at from public.categories where user_id = $1 and name = 'Only in target'",
      [target.id],
    );
    expect(extra.rows[0]!.deleted_at).not.toBeNull();
    const task = await db.query<{ title: string }>(
      "select title from public.tasks where user_id = $1 and deleted_at is null",
      [target.id],
    );
    expect(task.rows.map((r) => r.title)).toEqual(["Restored title"]);
    const profile = await db.query<{ kcal_target: number; role: string }>(
      "select kcal_target, role from public.profiles where id = $1",
      [target.id],
    );
    expect(profile.rows[0]).toEqual({ kcal_target: 1999, role: "owner" });
    expect(await liveCount("days", target.id)).toBe(1);
  });

  it("rejects an unknown mode and a newer export version", async () => {
    const data = await exportAllData(ctx(target));
    expect((await importData(ctx(target), data, "wipe")).ok).toBe(false);
    const newer = await importData(ctx(target), { ...data, version: 99 }, "merge");
    expect(newer.ok).toBe(false);
    const { error } = await target.client.rpc("import_user_data", { p_tables: {}, p_mode: "wipe" });
    expect(error?.code).toBe("22023");
  });
});
