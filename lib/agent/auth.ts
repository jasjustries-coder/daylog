import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimitHeaders, retryAfterSeconds } from "./limits";
import type { AgentContext } from "./registry";
import { hashToken, parseBearer, tokenProblem, type TokenScope } from "./tokens";

/**
 * Bearer-token authentication for /api/v1 and /api/mcp (PRD §4.11 "How agent requests are authorised"):
 * hash the token, look it up with the server-only service-role client, check revoked / expired, count the
 * request against the per-token rate limit, then hand back a ServiceContext for the token's owner.
 * Tokens never reach Supabase; the service-role key never leaves the server.
 */
export type AgentAuth =
  | { ok: true; ctx: AgentContext; headers: Record<string, string> }
  | { ok: false; status: 401 | 429 | 500; message: string; headers: Record<string, string> };

const CHALLENGE = { "WWW-Authenticate": 'Bearer realm="daylog"' };

export async function authenticateAgent(request: Request): Promise<AgentAuth> {
  const token = parseBearer(request.headers.get("authorization"));
  if (!token) {
    return {
      ok: false,
      status: 401,
      message:
        "Missing or malformed bearer token. Send `Authorization: Bearer dl_…` (create one in Settings → Agent access).",
      headers: CHALLENGE,
    };
  }

  const db = createAdminClient();
  const { data: row, error } = await db
    .from("api_tokens")
    .select("id, user_id, scope, expires_at, revoked_at, deleted_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) return { ok: false, status: 500, message: "Could not check the token.", headers: {} };
  if (!row) return { ok: false, status: 401, message: "Unknown token.", headers: CHALLENGE };
  const problem = tokenProblem(row);
  if (problem) {
    return {
      ok: false,
      status: 401,
      message: problem === "expired" ? "This token has expired." : "This token was revoked.",
      headers: CHALLENGE,
    };
  }

  const rate = await db.rpc("agent_rate_hit", { p_token_id: row.id });
  const hit = rate.data?.[0];
  if (rate.error || !hit) return { ok: false, status: 500, message: "Could not check the rate limit.", headers: {} };
  const resetAt = new Date(hit.reset_at);
  const headers = rateLimitHeaders({ used: hit.used, resetAt });
  if (!hit.allowed) {
    return {
      ok: false,
      status: 429,
      message: "Rate limit: 60 requests per minute per token. Wait and retry.",
      headers: { ...headers, "Retry-After": String(retryAfterSeconds(resetAt)) },
    };
  }

  return {
    ok: true,
    ctx: { db, userId: row.user_id, tokenId: row.id, scope: row.scope as TokenScope },
    headers,
  };
}
