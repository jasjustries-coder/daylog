import { describe, expect, it, vi } from "vitest";

// The registry imports server-only service modules; they are only inspected here, never run.
vi.mock("server-only", () => ({}));

const { TOOLS } = await import("@/lib/agent/tools");
const { toolDescription, toolInputSchema } = await import("@/lib/agent/schema");

const EXPECTED = [
  "get_day",
  "list_days",
  "search",
  "search_foods",
  "get_insights",
  "list_spends",
  "list_trackers",
  "plan_day",
  "add_task",
  "update_task",
  "delete_task",
  "start_timer",
  "stop_timer",
  "log_time_entry",
  "log_workout",
  "update_workout",
  "log_meal",
  "update_meal",
  "save_food",
  "log_metrics",
  "log_spend",
  "set_tracker_value",
  "write_reflection",
  "add_note",
  "get_photo_upload_url",
  "suggest_meal_items",
  "export_data",
];

describe("agent tool registry", () => {
  it("registers the slice's tools once each, with snake_case names", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toEqual(EXPECTED);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z_]*$/);
  });

  it("gives every tool a valid example and an object JSON schema (FR-AGT-8)", () => {
    for (const tool of TOOLS) {
      const parsed = tool.input.safeParse(tool.example);
      expect(parsed.success, `${tool.name}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      const schema = toolInputSchema(tool);
      expect(schema.type, tool.name).toBe("object");
      expect(schema.$schema, tool.name).toBeUndefined();
      expect(schema.examples, tool.name).toEqual([tool.example]);
      expect(toolDescription(tool)).toContain("Example input:");
    }
  });

  it("states units and date format in descriptions", () => {
    const text = (name: string) => TOOLS.find((t) => t.name === name)!.description;
    expect(text("log_meal")).toMatch(/kcal/);
    expect(text("log_workout")).toMatch(/kg/);
    expect(text("log_workout")).toMatch(/minutes/);
    expect(text("log_metrics")).toMatch(/kg/);
    expect(text("log_spend")).toMatch(/₹/);
    expect(text("list_spends")).toMatch(/₹/);
    for (const tool of TOOLS) {
      const schema = JSON.stringify(toolInputSchema(tool));
      if (schema.includes('"date"')) expect(schema, tool.name).toMatch(/YYYY-MM-DD/);
    }
  });

  it("marks reads and writes correctly", () => {
    const reads = TOOLS.filter((t) => t.scope === "read").map((t) => t.name);
    expect(reads.sort()).toEqual([
      "export_data",
      "get_day",
      "get_insights",
      "list_days",
      "list_spends",
      "list_trackers",
      "search",
      "search_foods",
      "suggest_meal_items",
    ]);
  });
});

describe("Phase 3 tool schemas", () => {
  const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
  const valid = (name: string, input: unknown) => tool(name).input.safeParse(input).success;

  it("search: needs words, checks dates, moods and the date order", () => {
    expect(valid("search", { query: "headache" })).toBe(true);
    expect(valid("search", { query: "gym", gym: true, mood_min: 3, mood_max: 5, tag: "deep-work", limit: 10 })).toBe(
      true,
    );
    expect(valid("search", { query: "  " })).toBe(false);
    expect(valid("search", { query: "x", from: "1/12/2026" })).toBe(false);
    expect(valid("search", { query: "x", mood_min: 6 })).toBe(false);
    expect(valid("search", { query: "x", from: "2026-12-02", to: "2026-12-01" })).toBe(false);
    expect(valid("search", { query: "x", limit: 500 })).toBe(false);
  });

  it("search_foods: name or barcode, at least 2 characters, units and basis described", () => {
    expect(valid("search_foods", { query: "greek yogurt" })).toBe(true);
    expect(valid("search_foods", { query: "8901058000290" })).toBe(true);
    expect(valid("search_foods", { query: "x" })).toBe(false);
    expect(valid("search_foods", { query: "   " })).toBe(false);
    expect(valid("search_foods", { query: "x".repeat(101) })).toBe(false);
    expect(valid("search_foods", {})).toBe(false);
    const text = tool("search_foods").description;
    expect(text).toMatch(/kcal/);
    expect(text).toMatch(/grams/);
    expect(text).toMatch(/per 100 g/);
    expect(text).toMatch(/serving/);
  });

  it("save_food: optional digits-only barcode for Open Food Facts results", () => {
    const base = { name: "Bar", kcal: 200, protein_g: 10 };
    expect(valid("save_food", base)).toBe(true);
    expect(valid("save_food", { ...base, barcode: "8901058000290" })).toBe(true);
    expect(valid("save_food", { ...base, barcode: "89-01" })).toBe(false);
  });

  it("get_insights: inclusive range of at most 731 days", () => {
    expect(valid("get_insights", { from: "2026-11-01", to: "2026-11-01" })).toBe(true);
    expect(valid("get_insights", { from: "2026-11-02", to: "2026-11-01" })).toBe(false);
    expect(valid("get_insights", { from: "2024-01-01", to: "2026-11-30" })).toBe(false);
    expect(valid("get_insights", { from: "2026-11-01" })).toBe(false);
    expect(tool("get_insights").description).toMatch(/kcal/);
    expect(tool("get_insights").description).toMatch(/kg/);
  });

  it("list_trackers: optional date", () => {
    expect(valid("list_trackers", {})).toBe(true);
    expect(valid("list_trackers", { date: "2026-12-01" })).toBe(true);
    expect(valid("list_trackers", { date: "tomorrow" })).toBe(false);
  });

  it("set_tracker_value: tracker by name or id, any value type, null clears", () => {
    expect(valid("set_tracker_value", { tracker: "Water", value: 2.5 })).toBe(true);
    expect(valid("set_tracker_value", { tracker_id: "00000000-0000-4000-8000-000000000000", value: true })).toBe(true);
    expect(valid("set_tracker_value", { tracker: "Journal", value: "Felt calm" })).toBe(true);
    expect(valid("set_tracker_value", { tracker: "Water", value: null })).toBe(true);
    expect(valid("set_tracker_value", { value: 3 })).toBe(false);
    expect(valid("set_tracker_value", { tracker: "Water" })).toBe(false);
    expect(valid("set_tracker_value", { tracker_id: "nope", value: 1 })).toBe(false);
    expect(tool("set_tracker_value").description).toMatch(/minutes/);
  });

  it("plan_day: tasks, a workout template or rest day, and My Foods meals", () => {
    expect(valid("plan_day", { tasks: [{ title: "Report" }] })).toBe(true);
    expect(valid("plan_day", { rest_day: true })).toBe(true);
    expect(valid("plan_day", { workout_template: "Push day" })).toBe(true);
    expect(valid("plan_day", { meals: [{ type: "lunch", food: "Dal and rice" }] })).toBe(true);
    expect(valid("plan_day", {})).toBe(false);
    expect(valid("plan_day", { rest_day: false })).toBe(false);
    expect(valid("plan_day", { rest_day: true, workout_template: "Push day" })).toBe(false);
    expect(valid("plan_day", { meals: [{ type: "lunch" }] })).toBe(false);
    expect(valid("plan_day", { meals: [{ type: "brunch", food: "Eggs" }] })).toBe(false);
    expect(valid("plan_day", { tasks: [] })).toBe(false);
  });

  it("search snippets turn highlight markers into **bold**", async () => {
    const { snippetToMarkdown } = await import("@/lib/agent/tools/search");
    expect(snippetToMarkdown("a \uE000headache\uE001 again")).toBe("a **headache** again");
    expect(snippetToMarkdown("plain")).toBe("plain");
  });
});

describe("suggest_meal_items portion hint", () => {
  const tool = TOOLS.find((t) => t.name === "suggest_meal_items")!;
  const photo_id = "7c6b5a49-3827-4e1d-9c0b-a9f8e7d6c5b4";
  const valid = (input: unknown) => tool.input.safeParse(input).success;

  it("takes an optional amount and unit with the meal screen's limits", () => {
    expect(valid({ photo_id })).toBe(true);
    expect(valid({ photo_id, amount: 60, unit: "g" })).toBe(true);
    expect(valid({ photo_id, amount: 1.5, unit: "katori" })).toBe(true);
    expect(valid({ photo_id, amount: 60 })).toBe(true);
    expect(valid({ photo_id, unit: "g" })).toBe(false);
    expect(valid({ photo_id, amount: 0, unit: "g" })).toBe(false);
    expect(valid({ photo_id, amount: 5001, unit: "g" })).toBe(false);
    expect(valid({ photo_id, amount: 60, unit: "oz" })).toBe(false);
  });
});
