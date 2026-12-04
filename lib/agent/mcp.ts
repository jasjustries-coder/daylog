import "server-only";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { AgentContext } from "./registry";
import { callTool } from "./run";
import { toolDescription, toolInputSchema } from "./schema";
import { findTool, TOOLS } from "./tools";

/**
 * Daylog MCP server (FR-AGT-2): the official SDK's Streamable HTTP transport in stateless mode (no session id,
 * JSON responses), so every request is self-contained and fits a serverless function. A new server is built
 * per request around the caller's AgentContext.
 */
const INSTRUCTIONS =
  "Daylog is the owner's private day planner and log. Dates are YYYY-MM-DD in the owner's time zone " +
  "(Asia/Kolkata by default) and a day starts at 04:00, so 01:30 still belongs to the previous date. Times are " +
  "24-hour HH:MM local time. Units: kg, cm, kcal, grams, minutes. Start with get_day to see today. Every write is " +
  "recorded and can be undone by the owner in Settings → Agent activity.";

export function buildMcpServer(ctx: AgentContext): Server {
  const server = new Server(
    { name: "daylog", title: "Daylog", version: "1.0.0" },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: toolDescription(t),
      inputSchema: toolInputSchema(t) as { type: "object"; [key: string]: unknown },
      annotations: {
        title: t.title,
        readOnlyHint: t.scope === "read",
        destructiveHint: t.name.startsWith("delete_"),
        idempotentHint: t.scope === "read",
        openWorldHint: false,
      },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = findTool(request.params.name);
    if (!tool) {
      return { content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }], isError: true };
    }
    const outcome = await callTool(ctx, tool, request.params.arguments ?? {});
    if (outcome.status !== 200) {
      const body = outcome.body as { error: string; fieldErrors?: Record<string, string> };
      const details = body.fieldErrors ? ` ${JSON.stringify(body.fieldErrors)}` : "";
      return { content: [{ type: "text", text: `Error ${outcome.status}: ${body.error}${details}` }], isError: true };
    }
    const body = outcome.body as { data: unknown; audit_id?: string | null };
    const result = { ...((body.data as object) ?? {}), ...(body.audit_id ? { audit_id: body.audit_id } : {}) };
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: result as Record<string, unknown>,
    };
  });

  return server;
}

/** Handles one Streamable HTTP request (POST with a JSON-RPC message or batch) for an authenticated agent. */
export async function handleMcpRequest(request: Request, ctx: AgentContext, body: unknown): Promise<Response> {
  const server = buildMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request, { parsedBody: body });
  } finally {
    // JSON responses are complete once returned; closing frees the per-request server.
    void transport.close();
    void server.close();
  }
}
