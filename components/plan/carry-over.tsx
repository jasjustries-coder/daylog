"use client";

import { useState, useTransition } from "react";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { carryOverToTomorrow } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";
import { dbTimeToHm } from "@/lib/time";

type Candidate = { id: string; title: string; status: string; planned_start: string | null; carry_count: number };

/** Today's unfinished tasks with bulk select and one-tap carry into tomorrow (FR-PLAN-2). */
export function CarryOver({ candidates }: { candidates: Candidate[] }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(candidates.map((c) => c.id)));
  const [pending, startTransition] = useTransition();
  // Drop selections for tasks that are no longer offered (carried, finished or deleted elsewhere).
  const chosen = candidates.filter((c) => selected.has(c.id));
  const allSelected = chosen.length === candidates.length;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function carry() {
    startTransition(async () => {
      const result = await carryOverToTomorrow(chosen.map((c) => c.id));
      if (!result.ok) toast.error(result.error);
      else toast.success(`Carried ${result.data.carried} ${result.data.carried === 1 ? "task" : "tasks"} to tomorrow`);
    });
  }

  if (candidates.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing left over from today.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {chosen.length} of {candidates.length} selected
        </p>
        <Button
          variant="ghost"
          className="h-11 px-3"
          onClick={() => setSelected(allSelected ? new Set() : new Set(candidates.map((c) => c.id)))}
        >
          {allSelected ? "Select none" : "Select all"}
        </Button>
      </div>
      <ul className="flex flex-col gap-1" aria-label="Unfinished tasks from today">
        {candidates.map((c) => {
          const start = dbTimeToHm(c.planned_start);
          return (
            <li key={c.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {[start, c.status === "doing" ? "Doing" : null, c.carry_count > 0 ? `×${c.carry_count}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <Button className="h-11" disabled={pending || chosen.length === 0} onClick={carry}>
        Carry over {chosen.length} <ArrowRight aria-hidden />
      </Button>
    </div>
  );
}
