import { describe, expect, it } from "vitest";
import {
  carriedCopy,
  carryOverCandidates,
  groupTasks,
  isUnfinished,
  sortTasks,
  toggledStatus,
  type TaskLike,
} from "@/lib/tasks";

let n = 0;
function task(over: Partial<TaskLike> = {}): TaskLike {
  n += 1;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    status: "todo",
    priority: 2,
    planned_start: null,
    planned_end: null,
    est_minutes: null,
    category_id: null,
    carry_count: 0,
    sort_order: 0,
    created_at: `2026-11-30T00:00:${String(n).padStart(2, "0")}Z`,
    deleted_at: null,
    ...over,
  };
}

describe("groupTasks", () => {
  it("puts timed tasks in start order, then untimed by priority", () => {
    const late = task({ title: "late", planned_start: "15:00:00" });
    const early = task({ title: "early", planned_start: "09:00:00" });
    const p3 = task({ title: "p3", priority: 3 });
    const p1 = task({ title: "p1", priority: 1 });
    const gone = task({ title: "gone", deleted_at: "2026-11-30T01:00:00Z" });
    const { timed, untimed } = groupTasks([late, p3, early, gone, p1]);
    expect(timed.map((t) => t.title)).toEqual(["early", "late"]);
    expect(untimed.map((t) => t.title)).toEqual(["p1", "p3"]);
    expect(sortTasks([late, p3, early, p1]).map((t) => t.title)).toEqual(["early", "late", "p1", "p3"]);
  });

  it("breaks ties by creation order", () => {
    const a = task({ title: "a" });
    const b = task({ title: "b" });
    expect(sortTasks([b, a]).map((t) => t.title)).toEqual(["a", "b"]);
  });
});

describe("status helpers", () => {
  it("toggles done and todo", () => {
    expect(toggledStatus("done")).toBe("todo");
    expect(toggledStatus("todo")).toBe("done");
    expect(toggledStatus("doing")).toBe("done");
    expect(toggledStatus("skipped")).toBe("done");
  });
  it("knows unfinished statuses", () => {
    expect(["todo", "doing", "done", "skipped"].map(isUnfinished)).toEqual([true, true, false, false]);
  });
});

describe("carry-over (FR-PLAN-2)", () => {
  it("offers unfinished tasks that are not carried yet", () => {
    const open = task({ title: "open" });
    const doing = task({ title: "doing", status: "doing" });
    const done = task({ title: "done", status: "done" });
    const skipped = task({ title: "skipped", status: "skipped" });
    const already = task({ title: "already" });
    const undone = task({ title: "carried then deleted" });
    const tomorrow = [
      { carried_from_task_id: already.id, deleted_at: null },
      { carried_from_task_id: undone.id, deleted_at: "2026-11-30T10:00:00Z" },
      { carried_from_task_id: null, deleted_at: null },
    ];
    expect(carryOverCandidates([open, doing, done, skipped, already, undone], tomorrow).map((t) => t.title)).toEqual([
      "open",
      "doing",
      "carried then deleted",
    ]);
  });

  it("copies the plan, links the original and bumps the carry count", () => {
    const original = task({
      title: "Write report",
      priority: 1,
      category_id: "c1",
      planned_start: "09:00:00",
      planned_end: "10:00:00",
      est_minutes: 60,
      carry_count: 2,
    });
    expect(carriedCopy(original, "day2")).toEqual({
      day_id: "day2",
      title: "Write report",
      category_id: "c1",
      priority: 1,
      planned_start: "09:00:00",
      planned_end: "10:00:00",
      est_minutes: 60,
      carried_from_task_id: original.id,
      carry_count: 3,
      sort_order: 0,
    });
  });
});
