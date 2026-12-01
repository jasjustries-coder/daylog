"use server";

import { refresh } from "next/cache";
import { undoAgentAction } from "@/lib/services/agent-activity";
import { createToken, revokeToken } from "@/lib/services/api-tokens";
import { getUserContext } from "@/lib/services/context";

/** Settings → Agent access and Agent activity (FR-AGT-1, FR-AGT-6). Thin wrappers over lib/services. */

export async function createApiToken(input: unknown) {
  const ctx = await getUserContext();
  const result = await createToken(ctx, input);
  if (result.ok) refresh();
  return result;
}

export async function revokeApiToken(id: string) {
  const ctx = await getUserContext();
  const result = await revokeToken(ctx, id);
  if (result.ok) refresh();
  return result;
}

export async function undoAgentActivity(id: string) {
  const ctx = await getUserContext();
  const result = await undoAgentAction(ctx, id);
  if (result.ok) refresh();
  return result;
}
