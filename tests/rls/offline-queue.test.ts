import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, todayFor } from "@/lib/day";
import { anon, deleteUsers, makeUser, type TestUser } from "./local";

// Offline write queue (FR-MOB-7) against the local stack: replays are applied once per op id, ops land on the day
// they were made, and offline_ops stays private. Services run with the owner's browser session, as server actions do.
vi.mock("server-only", () => ({}));

const { runOp } = await import("@/lib/services/offline-ops");
const days = await import("@/lib/services/days");
const metrics = await import("@/lib/services/metrics");
const tasks = await import("@/lib/services/tasks");
const time = await import("@/lib/services/time-entries");
const { getProfile } = await import("@/lib/services/profile");
type ServiceContext = import("@/lib/services/context").ServiceContext;

let owner: TestUser;
let other: TestUser;
let ctx: ServiceContext;

beforeAll(async () => {
  owner = await makeUser("offline-owner");
  other = await makeUser("offline-other");
  ctx = { db: owner.client, userId: owner.id };
});

afterAll(async () => {
  await deleteUsers(owner, other);
});

async function waterOn(dayId: string): Promise<number> {
  return (await metrics.getDayMetrics(ctx, dayId))?.water_ml ?? 0;
}

describe("offline queue", () => {
  it("a replay after a lost response does not add water twice", async () => {
    const { day } = await days.getOrCreateToday(ctx);
    const before = await waterOn(day.id);
    const id = randomUUID();
    const add = () => metrics.addWater(ctx, day.id, 250);

    const first = await runOp(ctx, "water.add", { id }, add);
    expect(first.ok).toBe(true);
    const replay = await runOp(ctx, "water.add", { id, replay: true }, add);
    expect(replay).toEqual(first);
    expect(await waterOn(day.id)).toBe(before + 250);

    // A new op id is a new change.
    await runOp(ctx, "water.add", { id: randomUUID(), replay: true }, add);
    expect(await waterOn(day.id)).toBe(before + 500);
  });

  it("rejects malformed op meta", async () => {
    const r = await runOp(ctx, "water.add", { id: "nope" }, () => metrics.addWater(ctx, "x", 250));
    expect(r.ok).toBe(false);
  });

  it("a replayed op lands on the day it was made, not the day it syncs", async () => {
    const profile = await getProfile(ctx);
    const at = new Date(Date.now() - 2 * 86_400_000);
    const madeOn = todayFor(profile, at);
    expect(madeOn).toBe(addDays(todayFor(profile), -2));
    const r = await runOp(ctx, "water.today", { id: randomUUID(), at: at.toISOString(), replay: true }, (op) =>
      metrics.addWaterToday(ctx, 250, { at: op.at }),
    );
    expect(r.ok).toBe(true);
    const day = await days.getDay(ctx, madeOn);
    expect(day?.id).toBe(r.ok ? r.data.day_id : null);
    expect(await waterOn(day!.id)).toBe(250);
  });

  it("only a replay may move the time into the past", async () => {
    const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const r = await runOp(ctx, "water.today", { id: randomUUID(), at }, (op) =>
      metrics.addWaterToday(ctx, 250, { at: op.at }),
    );
    const { day } = await days.getOrCreateToday(ctx);
    expect(r.ok && r.data.day_id).toBe(day.id);
  });

  it("creates use the op id, keep the tap time, and a replayed task add is not duplicated", async () => {
    const { day } = await days.getOrCreateToday(ctx);
    const id = randomUUID();
    const add = () => tasks.createTask(ctx, day.id, { title: "Offline task" }, { unplanned: true, id });
    const first = await runOp(ctx, "task.add", { id }, add);
    expect(first.ok && first.data.id).toBe(id);
    const again = await runOp(ctx, "task.add", { id, replay: true }, add);
    expect(again.ok).toBe(true);
    expect((await tasks.listTasks(ctx, day.id)).filter((t) => t.id === id)).toHaveLength(1);

    const doneAt = new Date(Date.now() - 60_000);
    const done = await tasks.setTaskStatus(ctx, id, "done", null, { at: doneAt });
    expect(done.ok && new Date(done.data.completed_at!).getTime()).toBe(doneAt.getTime());
  });

  it("a queued stop never ends a timer before it started", async () => {
    const { day } = await days.getOrCreateToday(ctx);
    const task = await tasks.createTask(ctx, day.id, { title: "Timed offline" }, { unplanned: true });
    if (!task.ok) throw new Error(task.error);
    const startedAt = new Date(Date.now() - 10 * 60_000);
    const entryId = randomUUID();
    const started = await time.startTimer(ctx, task.data.id, { at: startedAt, id: entryId });
    expect(started.ok && started.data.id).toBe(entryId);
    const stopped = await time.stopTimer(ctx, { at: new Date(startedAt.getTime() - 60_000) });
    expect(stopped.ok && stopped.data?.ended_at && new Date(stopped.data.ended_at).getTime()).toBe(startedAt.getTime());
  });

  it("offline_ops is private: another user sees nothing, anon cannot record", async () => {
    const mine = await owner.client.from("offline_ops").select("op_id").eq("user_id", owner.id);
    expect(mine.data?.length).toBeGreaterThan(0);
    const theirs = await other.client.from("offline_ops").select("op_id").eq("user_id", owner.id);
    expect(theirs.data).toEqual([]);
    const fromAnon = await anon.rpc("record_offline_op", { p_op_id: randomUUID(), p_kind: "x", p_result: null });
    expect(fromAnon.error).not.toBeNull();
  });
});
