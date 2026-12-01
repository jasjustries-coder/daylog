"use client";

import { startTransition, useOptimistic } from "react";
import Link from "next/link";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { undoAgentActivity } from "@/app/(app)/settings/agent-actions";

export type ActivityRow = {
  id: string;
  title: string;
  tool: string;
  token: string | null;
  when: string;
  summary: string;
  undone: boolean;
  canUndo: boolean;
  undoLabel: "Undo" | "Restore";
  undoUntil: string | null;
};

/** Settings → Agent activity (FR-AGT-6): every agent write, newest first, with one-tap undo. */
export function AgentActivityList({ items }: { items: ActivityRow[] }) {
  const [optimistic, markUndone] = useOptimistic(items, (state: ActivityRow[], id: string) =>
    state.map((a) => (a.id === id ? { ...a, undone: true, canUndo: false } : a)),
  );

  function undo(item: ActivityRow) {
    startTransition(async () => {
      markUndone(item.id);
      const result = await undoAgentActivity(item.id);
      if (result.ok) toast.success(item.undoLabel === "Restore" ? "Restored" : "Undone");
      else toast.error(result.error);
    });
  }

  if (optimistic.length === 0) {
    return (
      <EmptyState
        icon={Bot}
        title="No agent activity yet"
        description="When an agent logs or changes something with one of your tokens, it shows up here."
        action={{ href: "/settings/agents", label: "Manage tokens" }}
      />
    );
  }

  return (
    <ul className="flex flex-col gap-2 lg:max-w-2xl" aria-label="Agent activity">
      {optimistic.map((a) => (
        <li
          key={a.id}
          data-tool={a.tool}
          className="flex min-w-0 items-center gap-3 rounded-xl bg-card p-3 pl-4 ring-1 ring-foreground/10"
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-medium">{a.title}</span>
              {a.undone && <Badge variant="secondary">Undone</Badge>}
            </span>
            <span className="text-sm break-words text-muted-foreground">{a.summary}</span>
            <span className="text-xs text-muted-foreground">
              {a.when}
              {a.token ? ` · ${a.token}` : ""}
              {a.canUndo && a.undoUntil ? ` · until ${a.undoUntil}` : ""}
            </span>
          </div>
          {a.canUndo && (
            <Button variant="outline" className="h-11 shrink-0 px-4" onClick={() => undo(a)}>
              {a.undoLabel}
            </Button>
          )}
        </li>
      ))}
      <li className="pt-2 text-sm text-muted-foreground">
        <Link href="/settings/agents" className="font-medium text-primary underline-offset-4 hover:underline">
          Manage tokens
        </Link>
      </li>
    </ul>
  );
}
