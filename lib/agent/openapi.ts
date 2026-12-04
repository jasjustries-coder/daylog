import "server-only";

import { toolDescription, toolInputSchema } from "./schema";
import { TOOLS } from "./tools";

/** OpenAPI 3.1 for the REST API (FR-AGT-3), generated from the same tool registry and Zod schemas as MCP. */
export function buildOpenApi(origin: string): Record<string, unknown> {
  const error = {
    description: "Error",
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["ok", "error"],
          properties: {
            ok: { const: false },
            error: { type: "string" },
            fieldErrors: { type: "object", additionalProperties: { type: "string" } },
          },
        },
      },
    },
  };
  const paths: Record<string, unknown> = {};
  for (const tool of TOOLS) {
    paths[`/${tool.name}`] = {
      post: {
        operationId: tool.name,
        summary: tool.title,
        description: toolDescription(tool),
        tags: [tool.scope === "read" ? "read" : "write"],
        "x-scope": tool.scope === "read" ? "read" : "read_write",
        requestBody: {
          required: true,
          content: { "application/json": { schema: toolInputSchema(tool), example: tool.example } },
        },
        responses: {
          "200": {
            description: "Done",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "data"],
                  properties: {
                    ok: { const: true },
                    data: { description: "Tool result" },
                    audit_id: { type: ["string", "null"], description: "Agent activity entry (writes only)" },
                  },
                },
              },
            },
          },
          "400": error,
          "401": error,
          "403": { ...error, description: "Read-only token calling a write tool" },
          "413": { ...error, description: "Body larger than 1 MB" },
          "429": { ...error, description: "More than 60 requests per minute for this token" },
          "500": error,
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Daylog API",
      version: "1.0.0",
      description:
        "Personal Daylog REST API. Every tool of the MCP server (/api/mcp) is a POST endpoint taking the same JSON " +
        "input. Authenticate with `Authorization: Bearer <token>` from Settings → Agent access. Dates are " +
        "YYYY-MM-DD in the owner's time zone (a day starts at 04:00); times are 24-hour HH:MM; units kg, kcal, " +
        "grams, minutes. Limits: 60 requests per minute per token, 1 MB request body.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ bearer: [] }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "dl_…" } } },
    paths,
  };
}
