import "server-only";

import { displayPrefix, generateToken, hashToken } from "@/lib/agent/tokens";
import { createTokenSchema } from "@/lib/schemas/agent";
import { idSchema } from "@/lib/schemas/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ServiceContext } from "./context";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Personal access tokens (FR-AGT-1). The plain token exists only in the create response; the database keeps its
 * SHA-256 hash. Browsers cannot read token_hash or insert tokens (column grants), so creation runs here with the
 * service-role client for the signed-in owner; listing and revoking use the owner's own session.
 */
export type ApiToken = {
  id: string;
  name: string;
  token_prefix: string;
  scope: "read" | "read_write";
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

const COLUMNS = "id, name, token_prefix, scope, expires_at, last_used_at, revoked_at, created_at";
const DAY_MS = 24 * 60 * 60 * 1000;

export async function listTokens(ctx: ServiceContext): Promise<ApiToken[]> {
  const { data, error } = await ctx.db
    .from("api_tokens")
    .select(COLUMNS)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new ServiceError("Could not load tokens", error.code);
  return (data ?? []) as ApiToken[];
}

export async function createToken(
  ctx: ServiceContext,
  input: unknown,
  now: Date = new Date(),
): Promise<Result<{ token: string; record: ApiToken }>> {
  const parsed = createTokenSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const token = generateToken();
  const expires = parsed.data.expires_in_days;
  const { data, error } = await createAdminClient()
    .from("api_tokens")
    .insert({
      user_id: ctx.userId,
      name: parsed.data.name,
      scope: parsed.data.scope,
      token_hash: hashToken(token),
      token_prefix: displayPrefix(token),
      expires_at: expires ? new Date(now.getTime() + expires * DAY_MS).toISOString() : null,
    })
    .select(COLUMNS)
    .single();
  if (error || !data) return dbFail(error, "Could not create the token.");
  return ok({ token, record: data as ApiToken });
}

/** Revoking is immediate: the next request with the token gets 401. */
export async function revokeToken(ctx: ServiceContext, id: unknown): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown token");
  const { data, error } = await ctx.db
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error, "Could not revoke the token.");
  if (!data) return fail("That token is already revoked.");
  return ok({ id: data.id });
}
