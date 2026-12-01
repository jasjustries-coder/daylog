import { errorResponse, prepareAgentRequest } from "@/lib/agent/http";
import { handleMcpRequest } from "@/lib/agent/mcp";

/**
 * Daylog MCP server (FR-AGT-2): stateless Streamable HTTP. Clients POST JSON-RPC messages with a bearer token;
 * there are no sessions, so GET (server-sent stream) and DELETE (end session) are not offered.
 */
export async function POST(request: Request) {
  const prepared = await prepareAgentRequest(request, { readBody: true });
  if (!prepared.ok) return prepared.response;
  // One JSON-RPC message per request, so every tool call counts against the per-token rate limit.
  if (Array.isArray(prepared.body)) {
    return errorResponse(400, "Batched JSON-RPC requests are not supported. Send one message per request.");
  }
  const response = await handleMcpRequest(request, prepared.ctx, prepared.body);
  for (const [key, value] of Object.entries(prepared.headers)) response.headers.set(key, value);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function notAllowed() {
  return errorResponse(405, "This MCP server is stateless: POST JSON-RPC messages to /api/mcp.", { Allow: "POST" });
}

export const GET = notAllowed;
export const DELETE = notAllowed;
