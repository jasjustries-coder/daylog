import { describe, expect, it } from "vitest";
import {
  overlayHabits,
  overlayMealItems,
  overlayMetrics,
  overlayMoodEnergy,
  overlayRunning,
  overlaySets,
  overlayTasks,
  overlayTrackers,
  overlayWater,
  pendingIds,
  pendingMeals,
  type ItemLike,
  type PendingOp,
  type TaskLike,
} from "@/lib/offline-overlay";
import {
  backoffMs,
  classify,
  createMemoryStore,
  drain,
  enqueue,
  isNetworkError,
  MAX_SERVER_ATTEMPTS,
  opDate,
  resetBackoff,
  resolveOpTime,
  waitingLabel,
  type QueuedOp,
  type RunOutcome,
} from "@/lib/offline-queue";
import { opMetaSchema } from "@/lib/schemas/offline";

const IST = { timezone: "Asia/Kolkata", day_start_hour: 4 };
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function op(kind: string, args: unknown[], extra: Partial<QueuedOp> = {}): PendingOp {
  return { id: uuid(), kind, args, at: "2026-12-01T06:30:00.000Z", seq: ++n, ...extra };
}

describe("queue: enqueue and drain", () => {
  it("replays in FIFO order", async () => {
    const store = createMemoryStore();
    for (const label of ["a", "b", "c"]) {
      await enqueue(store, { id: uuid(), kind: "k", args: [label], label, at: new Date().toISOString() });
    }
    const seen: string[] = [];
    const report = await drain(store, async (o) => {
      seen.push(o.label);
      return { status: "ok" };
    });
    expect(seen).toEqual(["a", "b", "c"]);
    expect(report.applied).toHaveLength(3);
    expect(report.waiting).toBe(0);
    expect(await store.all()).toEqual([]);
  });

  it("keeps order by seq even when the store returns ops shuffled", async () => {
    const store = createMemoryStore();
    const ids = [uuid(), uuid(), uuid()];
    for (const id of ids) await enqueue(store, { id, kind: "k", args: [], label: id, at: "2026-12-01T00:00:00Z" });
    const shuffled = { ...store, all: async () => (await store.all()).reverse() };
    const seen: string[] = [];
    await drain(shuffled, async (o) => {
      seen.push(o.id);
      return { status: "ok" };
    });
    expect(seen).toEqual(ids);
  });

  it("enqueueing the same op id twice keeps one op (idempotent)", async () => {
    const store = createMemoryStore();
    const id = uuid();
    const a = await enqueue(store, { id, kind: "water.add", args: ["d", 250], label: "+250", at: "x" });
    const b = await enqueue(store, { id, kind: "water.add", args: ["d", 250], label: "+250", at: "x" });
    expect(b).toEqual(a);
    expect(await store.all()).toHaveLength(1);
  });

  it("stops at a transient failure so later ops never overtake it, and backs off", async () => {
    const store = createMemoryStore();
    await enqueue(store, { id: uuid(), kind: "k", args: [], label: "first", at: "x" });
    await enqueue(store, { id: uuid(), kind: "k", args: [], label: "second", at: "x" });
    const seen: string[] = [];
    const now = 1_000_000;
    const report = await drain(
      store,
      async (o) => {
        seen.push(o.label);
        return { status: "retry", error: "offline", network: true };
      },
      { now: () => now },
    );
    expect(seen).toEqual(["first"]);
    expect(report.retryAt).toBe(now + backoffMs(1));
    expect(report.waiting).toBe(2);
    const head = (await store.all()).find((o) => o.label === "first")!;
    expect(head.attempts).toBe(1);
    expect(head.lastError).toBe("offline");

    // Before the backoff ends nothing runs; after it, the head goes first.
    const early = await drain(store, async () => ({ status: "ok" }), { now: () => now + 1 });
    expect(early.applied).toEqual([]);
    const later: string[] = [];
    await drain(
      store,
      async (o) => {
        later.push(o.label);
        return { status: "ok" };
      },
      { now: () => now + backoffMs(1) },
    );
    expect(later).toEqual(["first", "second"]);
  });

  it("drops permanent failures, reports them, and carries on", async () => {
    const store = createMemoryStore();
    await enqueue(store, { id: uuid(), kind: "k", args: [], label: "bad", at: "x" });
    await enqueue(store, { id: uuid(), kind: "k", args: [], label: "good", at: "x" });
    const report = await drain(store, async (o) =>
      o.label === "bad" ? { status: "rejected", error: "That task no longer exists." } : { status: "ok" },
    );
    expect(report.rejected.map((r) => [r.op.label, r.error])).toEqual([["bad", "That task no longer exists."]]);
    expect(report.applied.map((o) => o.label)).toEqual(["good"]);
    expect(await store.all()).toEqual([]);
  });

  it("gives up on repeated server errors but never on network errors", async () => {
    const server = createMemoryStore();
    await enqueue(server, { id: uuid(), kind: "k", args: [], label: "x", at: "x" });
    let t = 0;
    const serverError = async (): Promise<RunOutcome> => ({ status: "retry", error: "500", network: false });
    for (let i = 0; i < MAX_SERVER_ATTEMPTS - 1; i++) {
      t += 10 * 60_000;
      expect((await drain(server, serverError, { now: () => t })).rejected).toEqual([]);
    }
    t += 10 * 60_000;
    expect((await drain(server, serverError, { now: () => t })).rejected).toHaveLength(1);

    const network = createMemoryStore();
    await enqueue(network, { id: uuid(), kind: "k", args: [], label: "x", at: "x" });
    t = 0;
    for (let i = 0; i < MAX_SERVER_ATTEMPTS * 2; i++) {
      t += 10 * 60_000;
      await drain(network, async () => ({ status: "retry", error: "offline", network: true }), { now: () => t });
    }
    expect(await network.all()).toHaveLength(1);
  });

  it("a thrown run counts as a transient failure", async () => {
    const store = createMemoryStore();
    await enqueue(store, { id: uuid(), kind: "k", args: [], label: "x", at: "x" });
    const report = await drain(store, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(report.retryAt).not.toBeNull();
    expect((await store.all())[0]!.attempts).toBe(1);
  });

  it("resetBackoff makes every op due now (the network came back)", async () => {
    const store = createMemoryStore();
    const o = await enqueue(store, { id: uuid(), kind: "k", args: [], label: "x", at: "x" });
    await store.put({ ...o, nextAttemptAt: Date.now() + 60_000, attempts: 3 });
    await resetBackoff(store);
    expect((await store.all())[0]!.nextAttemptAt).toBe(0);
  });
});

describe("queue: backoff and classification", () => {
  it("doubles from 5 s and caps at 5 minutes", () => {
    expect(backoffMs(0)).toBe(0);
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(3)).toBe(20_000);
    expect(backoffMs(10)).toBe(300_000);
  });

  it("classifies results and errors", () => {
    expect(classify({ result: { ok: true } })).toEqual({ status: "ok", data: undefined });
    expect(classify({ result: { ok: false, error: "Enter a title" } })).toEqual({
      status: "rejected",
      error: "Enter a title",
    });
    expect(classify({ result: { ok: false, error: "db", retryable: true } })).toMatchObject({
      status: "retry",
      network: false,
    });
    expect(classify({ thrown: new TypeError("Failed to fetch") })).toMatchObject({ status: "retry", network: true });
    expect(classify({ thrown: new Error("boom") })).toMatchObject({ status: "retry", network: false });
    expect(classify({ thrown: new Error("boom") }, false)).toMatchObject({ network: true });
  });

  it("recognises network errors across browsers", () => {
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(isNetworkError(new Error("Server Components render error"))).toBe(false);
  });

  it("validates op meta strictly", () => {
    expect(opMetaSchema.safeParse({ id: uuid(), at: "2026-12-01T10:00:00.000Z", replay: true }).success).toBe(true);
    expect(opMetaSchema.safeParse({ id: "x" }).success).toBe(false);
    expect(opMetaSchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it("labels the badge", () => {
    expect(waitingLabel(0, 0)).toBeNull();
    expect(waitingLabel(1, 0)).toBe("1 change waiting");
    expect(waitingLabel(3, 0)).toBe("3 changes waiting");
    expect(waitingLabel(0, 2)).toBe("2 photos waiting");
    expect(waitingLabel(2, 1)).toBe("2 changes and 1 photo waiting");
  });
});

describe("queue: time and day attribution", () => {
  const now = new Date("2026-12-02T00:00:00.000Z"); // 05:30 IST on the 2nd

  it("only a replay uses the client time, never later than now", () => {
    const at = "2026-12-01T18:00:00.000Z";
    expect(resolveOpTime({ at }, now)).toBe(now);
    expect(resolveOpTime({ at, replay: true }, now).toISOString()).toBe(at);
    expect(resolveOpTime({ at: "2026-12-03T00:00:00.000Z", replay: true }, now)).toBe(now);
    expect(resolveOpTime({ at: "garbage", replay: true }, now)).toBe(now);
    expect(resolveOpTime(undefined, now)).toBe(now);
  });

  it("an op made at 23:30 IST belongs to that date even if it syncs after midnight", () => {
    expect(opDate({ at: "2026-12-01T18:00:00.000Z" }, IST)).toBe("2026-12-01");
  });

  it("respects the 04:00 day start: 02:00 IST still counts as the previous day", () => {
    expect(opDate({ at: "2026-12-01T20:30:00.000Z" }, IST)).toBe("2026-12-01"); // 02:00 IST on the 2nd
    expect(opDate({ at: "2026-12-01T22:30:00.000Z" }, IST)).toBe("2026-12-02"); // 04:00 IST on the 2nd
  });
});

describe("overlays: pending changes stay visible", () => {
  const scope = { dayId: "day-1", date: "2026-12-01", settings: IST };

  it("tasks: adds on the scope date, status changes, timer starts", () => {
    const base: TaskLike[] = [
      { id: "t1", day_id: "day-1", title: "Write", status: "todo", skip_reason: null, completed_at: null },
      { id: "t2", day_id: "day-1", title: "Read", status: "todo", skip_reason: null, completed_at: null },
    ];
    const add = op("task.add", [{ title: "Call mum" }, true]);
    const otherDay = op("task.add", [{ title: "Tomorrow thing" }, true], { at: "2026-12-02T06:30:00.000Z" });
    const done = op("task.status", ["t1", "done", null]);
    const skip = op("task.status", ["t2", "skipped", "Rain"]);
    const out = overlayTasks(base, [skip, add, done, otherDay], scope, (input, o) => ({
      id: o.id,
      day_id: "day-1",
      title: String(input.title),
      status: "todo",
      skip_reason: null,
      completed_at: null,
    }));
    expect(out.map((t) => [t.title, t.status])).toEqual([
      ["Write", "done"],
      ["Read", "skipped"],
      ["Call mum", "todo"],
    ]);
    expect(out[0]!.completed_at).toBe(done.at);
    expect(out[1]!.skip_reason).toBe("Rain");
    expect(out[2]!.id).toBe(add.id);
    expect(pendingIds([add, done]).has("t1")).toBe(true);
    expect(pendingIds([add, done]).has(add.id)).toBe(true);
  });

  it("running timer follows queued starts, stops and done", () => {
    expect(overlayRunning(null, [op("timer.start", ["t1"])])).toBe("t1");
    expect(overlayRunning("t1", [op("timer.stop", [])])).toBeNull();
    expect(overlayRunning("t1", [op("task.status", ["t1", "done", null])])).toBeNull();
    expect(overlayRunning("t1", [op("task.status", ["t2", "done", null])])).toBe("t1");
  });

  it("habits: toggles and values on this day only", () => {
    const habits = [
      { id: "h1", done: false, value: null, numeric: null },
      { id: "h2", done: false, value: null, numeric: { amount: 20, unit: "min" } },
    ];
    const out = overlayHabits(
      habits,
      [
        op("habit.toggle", [{ habitId: "h1", dayId: "day-1", done: true }]),
        op("habit.value", [{ habitId: "h2", dayId: "day-1", value: 25 }]),
        op("habit.toggle", [{ habitId: "h1", dayId: "day-0", done: false }]),
      ],
      "day-1",
    );
    expect(out.map((h) => [h.done, h.value])).toEqual([
      [true, null],
      [true, 25],
    ]);
  });

  it("water: day taps plus quick-add taps made on the scope date, never below 0", () => {
    const ops = [
      op("water.add", ["day-1", 250]),
      op("water.today", [250]),
      op("water.today", [250], { at: "2026-12-02T06:30:00.000Z" }),
      op("water.add", ["day-2", 250]),
    ];
    expect(overlayWater(500, ops, scope)).toBe(1000);
    expect(overlayWater(0, [op("water.add", ["day-1", -250])], scope)).toBe(0);
    expect(overlayWater(0, [op("water.today", [250])], { dayId: "day-1" })).toBe(0);
  });

  it("mood, metrics and trackers", () => {
    expect(overlayMoodEnergy({ mood: 2, energy: 3 }, [op("mood", ["day-1", { mood: 4 }])], "day-1")).toEqual({
      mood: 4,
      energy: 3,
    });
    expect(overlayMetrics(null, [op("metrics", ["day-1", { weight_kg: 71.5, sleep_hours: 7 }])], "day-1")).toEqual({
      weight_kg: 71.5,
      sleep_hours: 7,
      sleep_quality: null,
      steps: null,
    });
    expect(overlayMetrics({ weight_kg: 70 }, [], "day-1")).toEqual({ weight_kg: 70 });
    expect(
      overlayTrackers(
        [{ id: "tr1", value: null }],
        [op("tracker", [{ trackerId: "tr1", dayId: "day-1", value: true }])],
        "day-1",
      ),
    ).toEqual([{ id: "tr1", value: true }]);
  });

  it("sets: queued adds are numbered after the exercise's last set; edits apply", () => {
    const sets = [{ id: "s1", exercise_id: "e1", set_no: 1, reps: 8 }];
    const add = op("set.add", [{ workout_id: "w1", exercise_id: "e1" }, { reps: 10 }]);
    const edit = op("set.update", [add.id, { reps: 12 }]);
    const elsewhere = op("set.add", [{ workout_id: "w2", exercise_id: "e1" }, { reps: 5 }]);
    const out = overlaySets(sets, [add, edit, elsewhere], "w1", (values, exerciseId, setNo, o) => ({
      id: o.id,
      exercise_id: exerciseId,
      set_no: setNo,
      reps: Number(values.reps),
    }));
    expect(out.map((s) => [s.set_no, s.reps])).toEqual([
      [1, 8],
      [2, 12],
    ]);
  });

  it("meal items: add, edit and scale", () => {
    const items: ItemLike[] = [
      { id: "i1", meal_id: "m1", name: "Rice", quantity: 1, kcal: 200, protein_g: 4, carbs_g: 44, fat_g: null },
    ];
    const add = op("item.add", ["m1", { name: "Dal", kcal: 150, protein_g: 9 }]);
    const out = overlayMealItems(
      items,
      [add, op("item.scale", ["i1", 2]), op("item.update", [add.id, { name: "Dal fry", kcal: 180, protein_g: 9 }])],
      "m1",
      (input, o) => ({
        id: o.id,
        meal_id: "m1",
        name: String(input.name),
        quantity: 1,
        kcal: Number(input.kcal),
        protein_g: Number(input.protein_g),
        carbs_g: null,
        fat_g: null,
      }),
    );
    expect(out.map((i) => [i.name, i.quantity, i.kcal])).toEqual([
      ["Rice", 2, 400],
      ["Dal fry", 1, 180],
    ]);
  });

  it("meals created offline on the scope date", () => {
    const meal = op("meal.create", [{}]);
    expect(pendingMeals([meal, op("water.today", [250])], scope).map((m) => m.id)).toEqual([meal.id]);
  });
});
