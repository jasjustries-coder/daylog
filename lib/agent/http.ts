import "server-only";

import { authenticateAgent } from "./auth";
import { readJsonBody } from "./limits";
import type { AgentContext } from "./registry";

/** Shared plumbing for /api/v1 and /api/mcp route handlers: auth, body limit, JSON responses. */

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function errorResponse(status: number, message: string, headers: Record<string, string> = {}): Response {
  return json(status, { ok: false, error: message }, headers);
}

export type Prepared =
  { ok: true; ctx: AgentContext; body: unknown; headers: Record<string, string> } | { ok: false; response: Response };

/** Authenticates the bearer token (401/429) and reads the JSON body with the 1 MB cap (413/400). */
export async function prepareAgentRequest(request: Request, opts: { readBody: boolean }): Promise<Prepared> {
  const auth = await authenticateAgent(request);
  if (!auth.ok) return { ok: false, response: errorResponse(auth.status, auth.message, auth.headers) };
  if (!opts.readBody) return { ok: true, ctx: auth.ctx, body: {}, headers: auth.headers };
  const body = await readJsonBody(request);
  if (!body.ok) return { ok: false, response: errorResponse(body.status, body.message, auth.headers) };
  return { ok: true, ctx: auth.ctx, body: body.value, headers: auth.headers };
}
