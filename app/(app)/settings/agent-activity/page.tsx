import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { AgentActivityList, type ActivityRow } from "@/components/settings/agent-activity";
import { Skeleton } from "@/components/ui/skeleton";
import { describeAffected, formatDateTime24, toolLabel, undoLabel } from "@/lib/agent/activity";
import { listAgentActivity } from "@/lib/services/agent-activity";
import { getUserContext } from "@/lib/services/context";
import { getProfile } from "@/lib/services/profile";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Agent activity" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader
        title="Agent activity"
        description="Changes made through the API or MCP. Undo adds and edits within 7 days; restore deletes within 30."
      />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <Activity />
      </Suspense>
    </>
  );
}

async function Activity() {
  const ctx = await getUserContext();
  const [items, profile] = await Promise.all([listAgentActivity(ctx), getProfile(ctx)]);
  const rows: ActivityRow[] = items.map((a) => ({
    id: a.id,
    title: toolLabel(a.tool),
    tool: a.tool,
    token: a.tokenName,
    when: formatDateTime24(a.createdAt, profile.timezone),
    summary: describeAffected(a.affected) || "No changes",
    undone: a.undoneAt !== null,
    canUndo: a.canUndo,
    undoLabel: undoLabel(a.affected),
    undoUntil: a.undoUntil ? formatDateTime24(a.undoUntil, profile.timezone) : null,
  }));
  return <AgentActivityList items={rows} />;
}
