import { z } from "zod";
import "@/lib/zod-config";
import type { AgentTool } from "./registry";

/**
 * JSON Schema (draft 2020-12) of a tool's input, generated from its Zod schema with `z.toJSONSchema` (input side,
 * so fields with defaults are optional). Used for MCP `inputSchema` and the OpenAPI request bodies.
 */
export function toolInputSchema(tool: Pick<AgentTool, "input" | "example">): Record<string, unknown> {
  const schema = z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete schema.$schema;
  return { ...schema, type: "object", examples: [tool.example] };
}

/** Description with the example input appended, for clients that ignore `examples`. */
export function toolDescription(tool: Pick<AgentTool, "description" | "example" | "scope">): string {
  const scope = tool.scope === "write" ? "Needs a read_write token." : "Read-only.";
  return `${tool.description} ${scope}\nExample input: ${JSON.stringify(tool.example)}`;
}
