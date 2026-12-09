import { connection } from "next/server";
import { isOwnerEmail } from "@/lib/auth";
import { getUsage } from "@/lib/services/usage";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

/** Small dot on More / Storage & usage when database or storage use is at 80% or more (FR-SET-5). */
export async function UsageDot({ className = "absolute -top-0.5 -right-1" }: { className?: string }) {
  await connection();
  try {
    const db = await createClient();
    const { data } = await db.auth.getClaims();
    const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
    if (!data?.claims?.sub || !isOwnerEmail(email, process.env.OWNER_EMAIL)) return null;
    const usage = await getUsage(db, { tables: false });
    if (!usage.warn) return null;
  } catch {
    return null;
  }
  return (
    <span
      data-testid="usage-dot"
      role="img"
      aria-label="Storage nearly full"
      className={cn(className, "block size-2.5 rounded-full bg-destructive ring-2 ring-background")}
    />
  );
}
