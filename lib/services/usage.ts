import "server-only";

import { toUsage, type RawUsage, type Usage } from "@/lib/usage";
import type { Db } from "./context";
import { ServiceError } from "./result";

/** Usage meter data (FR-SET-5). Takes a client, not a context, so the nav can call it without the owner redirect. */
export async function getUsage(db: Db, options: { tables?: boolean } = {}): Promise<Usage> {
  const { data, error } = await db.rpc("usage_stats", { p_tables: options.tables ?? true });
  if (error || !data) throw new ServiceError("Could not read usage", error?.code);
  return toUsage(data as unknown as RawUsage);
}
