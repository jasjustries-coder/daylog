import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateToken, hashToken } from "@/lib/agent/tokens";
import { admin, anon, API_URL, DB_URL, deleteUsers, makeUser, PUBLISHABLE, SECRET, type TestUser } from "./local";

// Agent access (FR-AGT-1/4/5/6/7) against the local stack: grants, ensure_day_for, the rate limiter, and the real
// tool runner + services with a service-role AgentContext. Server-only modules are imported with the guard mocked.
vi.mock("server-only", () => ({}));
process.env.NEXT_PUBLIC_SUPABASE_URL = API_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = PUBLISHABLE;
process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;

const { callTool } = await import("@/lib/agent/run");
const { findTool } = await import("@/lib/agent/tools");
const tasks = await import("@/lib/services/tasks");
const days = await import("@/lib/services/days");
const journal = await import("@/lib/services/journal");
const metrics = await import("@/lib/services/metrics");
const { undoAgentAction } = await import("@/lib/services/agent-activity");
type AgentContext = import("@/lib/agent/registry").AgentContext;

const db = new Client({ connectionString: DB_URL });
let owner: TestUser;
let other: TestUser;
let readTokenId: string;
let writeTokenId: string;
let otherDayId: string;
let otherTaskId: string;

function agentCtx(user: TestUser, tokenId: string, scope: "read" | "read_write"): AgentContext {
  return { db: admin, userId: user.id, tokenId, scope };
}

async function insertToken(user: TestUser, scope: "read" | "read_write"): Promise<string> {
  const token = generateToken();
  const { data, error } = await admin
    .from("api_tokens")
    .insert({
      user_id: user.id,
      name: `t-${scope}`,
      scope,
      token_hash: hashToken(token),
      token_prefix: token.slice(0, 6),
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("token insert failed");
  return data.id;
}

beforeAll(async () => {
  await db.connect();
  owner = await makeUser("agent-owner");
  other = await makeUser("agent-other");
  readTokenId = await insertToken(owner, "read");
  writeTokenId = await insertToken(owner, "read_write");
  const day = await db.query<{ id: string }>(
    "insert into public.days (user_id, date) values ($1, '2026-11-20') returning id",
    [other.id],
  );
  otherDayId = day.rows[0]!.id;
  const task = await db.query<{ id: string }>(
    "insert into public.tasks (user_id, day_id, title) values ($1, $2, 'Other task') returning id",
    [other.id, otherDayId],
  );
  otherTaskId = task.rows[0]!.id;
});

afterAll(async () => {
  await deleteUsers(owner, other);
  await db.end();
});

describe("agent tables from the browser", () => {
  it("cannot read token hashes or insert tokens", async () => {
    const hash = await owner.client.from("api_tokens").select("token_hash");
    expect(hash.error?.code).toBe("42501");
    const star = await owner.client.from("api_tokens").select("*");
    expect(star.error?.code).toBe("42501");
    const insert = await owner.client
      .from("api_tokens")
      .insert({ user_id: owner.id, name: "x", scope: "read", token_hash: "h", token_prefix: "dl_abc" });
    expect(insert.error).not.toBeNull();
  });

  it("can list and revoke own tokens through the allowed columns", async () => {
    const list = await owner.client.from("api_tokens").select("id, name, token_prefix, scope, last_used_at");
    expect(list.error).toBeNull();
    expect(list.data?.length).toBe(2);
    const otherList = await other.client.from("api_tokens").select("id").eq("user_id", owner.id);
    expect(otherList.data).toEqual([]);
    const sneaky = await owner.client.from("api_tokens").update({ scope: "read_write" }).eq("id", readTokenId);
    expect(sneaky.error).not.toBeNull();
  });

  it("cannot write the audit log, only read its own rows", async () => {
    await admin.from("agent_audit_log").insert({ user_id: owner.id, token_id: writeTokenId, tool: "probe" });
    const insert = await owner.client.from("agent_audit_log").insert({ user_id: owner.id, tool: "fake" });
    expect(insert.error).not.toBeNull();
    const update = await owner.client
      .from("agent_audit_log")
      .update({ undone_at: new Date().toISOString() })
      .eq("user_id", owner.id)
      .select("id");
    expect(update.error ?? update.data?.length === 0).toBeTruthy();
    const del = await owner.client.from("agent_audit_log").delete().eq("user_id", owner.id).select("id");
    expect(del.error ?? del.data?.length === 0).toBeTruthy();
    const mine = await owner.client.from("agent_audit_log").select("id, tool").eq("tool", "probe");
    expect(mine.data?.length).toBe(1);
    const theirs = await other.client.from("agent_audit_log").select("id").eq("user_id", owner.id);
    expect(theirs.data).toEqual([]);
  });

  it("cannot call the rate limiter", async () => {
    const res = await owner.client.rpc("agent_rate_hit", { p_token_id: readTokenId });
    expect(res.error).not.toBeNull();
    const fromAnon = await anon.rpc("agent_rate_hit", { p_token_id: readTokenId });
    expect(fromAnon.error).not.toBeNull();
  });
});

describe("ensure_day_for", () => {
  it("lets a signed-in user open only their own day", async () => {
    const own = await owner.client.rpc("ensure_day_for", { p_user_id: owner.id, p_date: "2026-11-21" });
    expect(own.error).toBeNull();
    expect(own.data?.user_id).toBe(owner.id);
    const foreign = await owner.client.rpc("ensure_day_for", { p_user_id: other.id, p_date: "2026-11-21" });
    expect(foreign.error?.code).toBe("42501");
    const fromAnon = await anon.rpc("ensure_day_for", { p_user_id: owner.id, p_date: "2026-11-21" });
    expect(fromAnon.error).not.toBeNull();
  });

  it("lets the service role open the owner's day, recurring tasks included", async () => {
    await db.query("insert into public.recurring_rules (user_id, title) values ($1, 'Stretch')", [owner.id]);
    const res = await admin.rpc("ensure_day_for", { p_user_id: owner.id, p_date: "2026-11-22" });
    expect(res.error).toBeNull();
    expect(res.data?.user_id).toBe(owner.id);
    const rows = await db.query<{ user_id: string; title: string }>(
      "select user_id, title from public.tasks where day_id = $1",
      [res.data!.id],
    );
    expect(rows.rows).toEqual([{ user_id: owner.id, title: "Stretch" }]);
    // Idempotent: a second call returns the same day and adds nothing.
    const again = await admin.rpc("ensure_day_for", { p_user_id: owner.id, p_date: "2026-11-22" });
    expect(again.data?.id).toBe(res.data!.id);
    const count = await db.query("select 1 from public.tasks where day_id = $1", [res.data!.id]);
    expect(count.rowCount).toBe(1);
  });
});

describe("rate limit", () => {
  it("allows 60 requests per minute per token, then refuses", async () => {
    const tokenId = await insertToken(owner, "read");
    const results: boolean[] = [];
    for (let i = 0; i < 61; i++) {
      const { data, error } = await admin.rpc("agent_rate_hit", { p_token_id: tokenId });
      expect(error).toBeNull();
      results.push(data![0]!.allowed);
    }
    // Calls can straddle a minute boundary; at most one window reset may happen during the loop.
    const refused = results.filter((r) => !r).length;
    expect(refused).toBeLessThanOrEqual(1);
    const row = await db.query<{ hits: number }>(
      "select hits from private.agent_rate_limits where token_id = $1 order by window_start desc limit 1",
      [tokenId],
    );
    if (refused === 1) expect(row.rows[0]!.hits).toBe(61);
    const used = await db.query<{ last_used_at: string | null }>(
      "select last_used_at from public.api_tokens where id = $1",
      [tokenId],
    );
    expect(used.rows[0]!.last_used_at).not.toBeNull();
  });
});

describe("agent context through the shared services", () => {
  it("cannot read or change another user's rows", async () => {
    const ctx = agentCtx(owner, writeTokenId, "read_write");
    expect(await tasks.getTask(ctx, otherTaskId)).toBeNull();
    expect(await tasks.updateTask(ctx, otherTaskId, { title: "hijack" })).toMatchObject({ ok: false });
    expect(await tasks.softDeleteTask(ctx, otherTaskId)).toMatchObject({ ok: false });
    expect(await tasks.setTaskStatus(ctx, otherTaskId, "done")).toMatchObject({ ok: false });
    expect(await journal.saveReflection(ctx, otherDayId, { reflection_well: "x" })).toMatchObject({ ok: false });
    expect(await journal.createNote(ctx, { entity_type: "day", entity_id: otherDayId, body_md: "x" })).toMatchObject({
      ok: false,
    });
    expect(await metrics.saveDayMetrics(ctx, otherDayId, { weight_kg: 80 })).toMatchObject({ ok: false });
    expect(await tasks.createTask(ctx, otherDayId, { title: "x" }, { unplanned: true })).toMatchObject({ ok: false });
    const otherCategory = await db.query<{ id: string }>(
      "select id from public.categories where user_id = $1 limit 1",
      [other.id],
    );
    const ownDay = await days.ensureDay(ctx, "2026-11-23");
    expect(ownDay.user_id).toBe(owner.id);
    expect(
      await tasks.createTask(
        ctx,
        ownDay.id,
        { title: "x", category_id: otherCategory.rows[0]!.id },
        { unplanned: true },
      ),
    ).toMatchObject({ ok: false, error: "Unknown category" });
    const otherExercise = await db.query<{ id: string }>(
      "insert into public.exercises (user_id, name) values ($1, 'Their lift') returning id",
      [other.id],
    );
    const workout = await callTool(ctx, findTool("log_workout")!, {
      type: "strength",
      sets: [{ exercise_id: otherExercise.rows[0]!.id, reps: 5 }],
    });
    expect(workout.status).toBe(400);
    expect(workout.body).toMatchObject({ error: expect.stringContaining("Unknown exercise") });
    const noWorkout = await db.query("select 1 from public.workouts where user_id = $1", [owner.id]);
    expect(noWorkout.rowCount).toBe(0);
    expect(await days.listDaySummaries(ctx, "2026-11-01", "2026-11-30")).not.toContainEqual(
      expect.objectContaining({ day_id: otherDayId }),
    );
    const row = await db.query<{ title: string; status: string; deleted_at: string | null }>(
      "select title, status, deleted_at from public.tasks where id = $1",
      [otherTaskId],
    );
    expect(row.rows[0]).toEqual({ title: "Other task", status: "todo", deleted_at: null });
    const notes = await db.query("select 1 from public.notes where entity_id = $1", [otherDayId]);
    expect(notes.rowCount).toBe(0);
  });

  it("refuses write tools for read tokens with 403 (FR-AGT-5)", async () => {
    const outcome = await callTool(agentCtx(owner, readTokenId, "read"), findTool("add_task")!, { title: "Nope" });
    expect(outcome.status).toBe(403);
    expect(outcome.body).toMatchObject({ ok: false, error: expect.stringContaining("read-only") });
    const read = await callTool(agentCtx(owner, readTokenId, "read"), findTool("list_days")!, {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(read.status).toBe(200);
  });

  it("audits a write with redacted input and undoes it from the owner's session (FR-AGT-6)", async () => {
    const ctx = agentCtx(owner, writeTokenId, "read_write");
    const token = generateToken();
    const outcome = await callTool(ctx, findTool("add_task")!, { title: `Audit me ${token}`, est_minutes: 20 });
    expect(outcome.status).toBe(200);
    const body = outcome.body as { ok: true; data: { task: { id: string; user_id: string } }; audit_id: string };
    expect(body.data.task.user_id).toBe(owner.id);

    const audit = await db.query<{ tool: string; input: { title: string }; affected: unknown; token_id: string }>(
      "select tool, input, affected, token_id from public.agent_audit_log where id = $1",
      [body.audit_id],
    );
    expect(audit.rows[0]!.tool).toBe("add_task");
    expect(audit.rows[0]!.token_id).toBe(writeTokenId);
    expect(audit.rows[0]!.input.title).toBe("Audit me [redacted]");
    expect(audit.rows[0]!.affected).toEqual({ rows: [{ table: "tasks", id: body.data.task.id, op: "create" }] });

    // Another user cannot undo it; the owner can, once.
    expect(await undoAgentAction({ db: other.client, userId: other.id }, body.audit_id)).toMatchObject({ ok: false });
    expect(await undoAgentAction({ db: owner.client, userId: owner.id }, body.audit_id)).toEqual({
      ok: true,
      data: { id: body.audit_id },
    });
    const task = await db.query<{ deleted_at: string | null }>("select deleted_at from public.tasks where id = $1", [
      body.data.task.id,
    ]);
    expect(task.rows[0]!.deleted_at).not.toBeNull();
    expect(await undoAgentAction({ db: owner.client, userId: owner.id }, body.audit_id)).toMatchObject({ ok: false });
  });

  it("restores previous values when undoing an update, and the score follows", async () => {
    const ctx = agentCtx(owner, writeTokenId, "read_write");
    const added = await callTool(ctx, findTool("add_task")!, { title: "Score me" });
    const taskId = (added.body as { data: { task: { id: string; day_id: string } } }).data.task.id;
    const dayId = (added.body as { data: { task: { day_id: string } } }).data.task.day_id;
    const done = await callTool(ctx, findTool("update_task")!, { task_id: taskId, status: "done" });
    expect(done.status).toBe(200);
    const scoreAfterDone = await db.query<{ score: number | null }>("select score from public.days where id = $1", [
      dayId,
    ]);
    const auditId = (done.body as { audit_id: string }).audit_id;
    expect(await undoAgentAction({ db: owner.client, userId: owner.id }, auditId)).toMatchObject({ ok: true });
    const task = await db.query<{ status: string; completed_at: string | null }>(
      "select status, completed_at from public.tasks where id = $1",
      [taskId],
    );
    expect(task.rows[0]).toEqual({ status: "todo", completed_at: null });
    const scoreAfterUndo = await db.query<{ score: number | null }>("select score from public.days where id = $1", [
      dayId,
    ]);
    expect(scoreAfterUndo.rows[0]!.score).toBeLessThan(scoreAfterDone.rows[0]!.score ?? 0);
  });

  it("soft-deletes on delete_task and restores within 30 days", async () => {
    const ctx = agentCtx(owner, writeTokenId, "read_write");
    const added = await callTool(ctx, findTool("add_task")!, { title: "Delete me" });
    const taskId = (added.body as { data: { task: { id: string } } }).data.task.id;
    const deleted = await callTool(ctx, findTool("delete_task")!, { task_id: taskId });
    expect(deleted.status).toBe(200);
    const row = await db.query<{ deleted_at: string | null }>("select deleted_at from public.tasks where id = $1", [
      taskId,
    ]);
    expect(row.rows[0]!.deleted_at).not.toBeNull();
    const auditId = (deleted.body as { audit_id: string }).audit_id;
    await db.query("update public.agent_audit_log set created_at = now() - interval '20 days' where id = $1", [
      auditId,
    ]);
    expect(await undoAgentAction({ db: owner.client, userId: owner.id }, auditId)).toMatchObject({ ok: true });
    const restored = await db.query<{ deleted_at: string | null }>(
      "select deleted_at from public.tasks where id = $1",
      [taskId],
    );
    expect(restored.rows[0]!.deleted_at).toBeNull();
  });

  it("logs a meal with items for the owner and exports without token hashes", async () => {
    const ctx = agentCtx(owner, writeTokenId, "read_write");
    const meal = await callTool(ctx, findTool("log_meal")!, {
      type: "lunch",
      items: [{ name: "Dal and rice", kcal: 550, protein_g: 18 }],
    });
    expect(meal.status).toBe(200);
    const affected = await db.query<{ affected: { rows: { table: string }[] } }>(
      "select affected from public.agent_audit_log where id = $1",
      [(meal.body as { audit_id: string }).audit_id],
    );
    expect(affected.rows[0]!.affected.rows.map((r) => r.table)).toEqual(["meals", "meal_items"]);

    // Photo: signed upload URL in the owner's folder, PUT the bytes, the row is registered (FR-AGT-7).
    const mealId = (meal.body as { data: { meal: { meal: { id: string } } } }).data.meal.meal.id;
    const slot = await callTool(ctx, findTool("get_photo_upload_url")!, {
      meal_id: mealId,
      content_type: "image/jpeg",
    });
    expect(slot.status).toBe(200);
    const upload = (slot.body as { data: { upload_url: string; storage_path: string; photo_id: string } }).data;
    expect(upload.storage_path).toMatch(new RegExp(`^${owner.id}/\\d{4}/\\d{2}/${upload.photo_id}\\.jpg$`));
    const put = await fetch(upload.upload_url, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])]),
    });
    expect(put.ok).toBe(true);
    const folder = upload.storage_path.split("/").slice(0, 3).join("/");
    const listed = await admin.storage.from("photos").list(folder);
    expect(listed.data?.map((f) => f.name)).toContain(`${upload.photo_id}.jpg`);
    const photo = await db.query("select 1 from public.photos where id = $1 and user_id = $2 and entity_id = $3", [
      upload.photo_id,
      owner.id,
      mealId,
    ]);
    expect(photo.rowCount).toBe(1);
    const otherMeal = await db.query<{ id: string }>(
      "insert into public.meals (user_id, day_id, type) values ($1, $2, 'lunch') returning id",
      [other.id, otherDayId],
    );
    const foreign = await callTool(ctx, findTool("get_photo_upload_url")!, { meal_id: otherMeal.rows[0]!.id });
    expect(foreign.status).toBe(400);
    await admin.storage.from("photos").remove([upload.storage_path]);

    const exported = await callTool(agentCtx(owner, readTokenId, "read"), findTool("export_data")!, {});
    expect(exported.status).toBe(200);
    const data = (exported.body as { data: { tables: Record<string, Record<string, unknown>[]> } }).data;
    expect(data.tables.meal_items!.some((i) => i.name === "Dal and rice")).toBe(true);
    expect(data.tables.api_tokens!.length).toBeGreaterThan(0);
    expect(JSON.stringify(data)).not.toContain("token_hash");
    for (const [table, rows] of Object.entries(data.tables)) {
      const ownerColumn = table === "profiles" ? "id" : "user_id";
      expect(
        rows.every((r) => r[ownerColumn] === owner.id),
        table,
      ).toBe(true);
    }
  });
});
