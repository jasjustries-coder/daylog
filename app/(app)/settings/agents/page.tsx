import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { AgentTokens, type TokenRow } from "@/components/settings/agent-tokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime24 } from "@/lib/agent/activity";
import { tokenProblem } from "@/lib/agent/tokens";
import { listTokens } from "@/lib/services/api-tokens";
import { getUserContext } from "@/lib/services/context";
import { getProfile } from "@/lib/services/profile";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Agent access" };

const DEFAULT_APP_URL = "https://daylog-livid-three.vercel.app";

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader
        title="Agent access"
        description="Tokens let Claude Code, scripts and other agents read and log your data through the API."
      />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <Tokens />
      </Suspense>
      <p className="text-sm text-muted-foreground">
        Every change an agent makes is listed in{" "}
        <Link href="/settings/agent-activity" className="font-medium text-primary underline-offset-4 hover:underline">
          Agent activity
        </Link>
        , where you can undo it.
      </p>
    </>
  );
}

async function Tokens() {
  const ctx = await getUserContext();
  const [tokens, profile] = await Promise.all([listTokens(ctx), getProfile(ctx)]);
  const now = new Date();
  const rows: TokenRow[] = tokens.map((t) => ({
    id: t.id,
    name: t.name,
    prefix: t.token_prefix,
    scope: t.scope,
    state: tokenProblem(t, now) ?? "active",
    created: formatDateTime24(t.created_at, profile.timezone),
    lastUsed: t.last_used_at ? formatDateTime24(t.last_used_at, profile.timezone) : "Never",
    expires: t.expires_at ? formatDateTime24(t.expires_at, profile.timezone) : "Never",
  }));
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL).replace(/\/$/, "");
  return <AgentTokens tokens={rows} appUrl={appUrl} />;
}
