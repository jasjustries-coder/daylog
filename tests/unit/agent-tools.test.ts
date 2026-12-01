import { describe, expect, it, vi } from "vitest";

// The registry imports server-only service modules; they are only inspected here, never run.
vi.mock("server-only", () => ({}));

const { TOOLS } = await import("@/lib/agent/tools");
const { toolDescription, toolInputSchema } = await import("@/lib/agent/schema");

const EXPECTED = [
  "get_day",
  "list_days",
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
  "write_reflection",
  "add_note",
  "get_photo_upload_url",
  "export_data",
];

describe("agent tool registry", () => {
  it("registers the slice's tools once each, with snake_case names", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toEqual(EXPECTED);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z_]*$/);
  });

  it("keeps the TODO stubs out of the registry", () => {
    const names = TOOLS.map((t) => t.name);
    for (const stub of ["search", "get_insights", "search_foods", "set_tracker_value"]) {
      expect(names).not.toContain(stub);
    }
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
    for (const tool of TOOLS) {
      const schema = JSON.stringify(toolInputSchema(tool));
      if (schema.includes('"date"')) expect(schema, tool.name).toMatch(/YYYY-MM-DD/);
    }
  });

  it("marks reads and writes correctly", () => {
    const reads = TOOLS.filter((t) => t.scope === "read").map((t) => t.name);
    expect(reads.sort()).toEqual(["export_data", "get_day", "list_days"]);
  });
});
