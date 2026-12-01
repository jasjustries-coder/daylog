import { errorResponse, json, prepareAgentRequest } from "@/lib/agent/http";
import { callTool } from "@/lib/agent/run";
import { findTool } from "@/lib/agent/tools";

/** REST mirror of every MCP tool (FR-AGT-3): `POST /api/v1/<tool_name>` with the tool's JSON input. */
export async function POST(request: Request, { params }: RouteContext<"/api/v1/[tool]">) {
  const { tool: name } = await params;
  const tool = findTool(name);
  const prepared = await prepareAgentRequest(request, { readBody: true });
  if (!prepared.ok) return prepared.response;
  if (!tool) return errorResponse(404, `Unknown tool "${name}". See /api/v1/openapi.json.`, prepared.headers);
  const outcome = await callTool(prepared.ctx, tool, prepared.body);
  return json(outcome.status, outcome.body, prepared.headers);
}

export async function GET(_request: Request, { params }: RouteContext<"/api/v1/[tool]">) {
  const { tool } = await params;
  return errorResponse(405, `Use POST /api/v1/${tool} with a JSON body.`, { Allow: "POST" });
}
