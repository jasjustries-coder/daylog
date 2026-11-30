import { describe, expect, it } from "vitest";
import { moodEnergySchema, noteSchema, reflectionSchema, taskSchema, timeEntrySchema } from "@/lib/schemas/daily";

const uuid = "123e4567-e89b-42d3-a456-426614174000";

describe("taskSchema", () => {
  it("fills defaults and nulls", () => {
    expect(taskSchema.parse({ title: "  Gym  " })).toEqual({
      title: "Gym",
      category_id: null,
      priority: 2,
      planned_start: null,
      planned_end: null,
      est_minutes: null,
    });
  });
  it("rejects end before start and end without start", () => {
    expect(taskSchema.safeParse({ title: "x", planned_start: "10:00", planned_end: "09:00" }).success).toBe(false);
    expect(taskSchema.safeParse({ title: "x", planned_end: "09:00" }).success).toBe(false);
    expect(taskSchema.safeParse({ title: "x", planned_start: "09:00", planned_end: "10:30" }).success).toBe(true);
  });
  it("rejects bad times, priorities and empty titles", () => {
    expect(taskSchema.safeParse({ title: "x", planned_start: "9:00" }).success).toBe(false);
    expect(taskSchema.safeParse({ title: "x", priority: 4 }).success).toBe(false);
    expect(taskSchema.safeParse({ title: "  " }).success).toBe(false);
  });
});

describe("other schemas", () => {
  it("time entries need 24-hour start and end", () => {
    expect(timeEntrySchema.parse({ start: "14:00", end: "16:30" })).toEqual({
      task_id: null,
      start: "14:00",
      end: "16:30",
      note: null,
    });
    expect(timeEntrySchema.safeParse({ start: "2pm", end: "16:30" }).success).toBe(false);
  });
  it("reflection blanks become null", () => {
    expect(reflectionSchema.parse({ reflection_well: " ", reflection_bad: "x" })).toEqual({
      reflection_well: null,
      reflection_bad: "x",
      reflection_change: null,
    });
  });
  it("mood and energy are 1–5 and at least one is given", () => {
    expect(moodEnergySchema.safeParse({ mood: 3 }).success).toBe(true);
    expect(moodEnergySchema.safeParse({ energy: null }).success).toBe(true);
    expect(moodEnergySchema.safeParse({ mood: 6 }).success).toBe(false);
    expect(moodEnergySchema.safeParse({}).success).toBe(false);
  });
  it("notes need a body and a known entity", () => {
    expect(noteSchema.safeParse({ entity_type: "day", entity_id: uuid, body_md: "hi" }).success).toBe(true);
    expect(noteSchema.safeParse({ entity_type: "day", entity_id: uuid, body_md: " " }).success).toBe(false);
    expect(noteSchema.safeParse({ entity_type: "habit", entity_id: uuid, body_md: "x" }).success).toBe(false);
  });
});
