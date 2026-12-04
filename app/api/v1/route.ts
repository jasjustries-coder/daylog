import { json, prepareAgentRequest } from "@/lib/agent/http";
import { TOOLS } from "@/lib/agent/tools";

/** Index of the REST API for an authenticated token: its scope and the tools it can call. */
export async function GET(request: Request) {
  const prepared = await prepareAgentRequest(request, { readBody: false });
  if (!prepared.ok) return prepared.response;
  return json(
    200,
    {
      ok: true,
      data: {
        scope: prepared.ctx.scope,
        openapi: "/api/v1/openapi.json",
        tools: TOOLS.map((t) => ({ name: t.name, scope: t.scope, path: `/api/v1/${t.name}`, method: "POST" })),
      },
    },
    prepared.headers,
  );
}
