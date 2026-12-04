"use client";

import { startTransition, useOptimistic } from "react";
import { BedDouble, Check, Dumbbell, X } from "lucide-react";
import { toast } from "sonner";
import { planWorkout } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";
import type { TemplateOption } from "@/lib/services/planning";
import { cn } from "@/lib/utils";

type Choice = { kind: "template"; templateId: string } | { kind: "rest" } | { kind: "none" };

function sameChoice(a: Choice, b: Choice) {
  if (a.kind !== b.kind) return false;
  return a.kind !== "template" || (b.kind === "template" && a.templateId === b.templateId);
}

/** Plan the day's workout (FR-PLAN-3): pick a template or "Rest day"; tap the chosen one again to clear it. */
export function WorkoutPlan({
  dayId,
  templates,
  current,
}: {
  dayId: string;
  templates: TemplateOption[];
  current: Choice;
}) {
  const [choice, setChoice] = useOptimistic<Choice, Choice>(current, (_, next) => next);

  function choose(next: Choice) {
    const target: Choice = sameChoice(choice, next) ? { kind: "none" } : next;
    startTransition(async () => {
      setChoice(target);
      const result = await planWorkout({
        day_id: dayId,
        choice: target.kind === "template" ? { kind: "template", template_id: target.templateId } : target,
      });
      if (!result.ok) toast.error(result.error);
      else
        toast.success(
          target.kind === "rest"
            ? "Rest day planned"
            : target.kind === "none"
              ? "Workout plan cleared"
              : "Workout planned",
        );
    });
  }

  const options: { key: string; label: string; choice: Choice; icon: typeof Dumbbell }[] = [
    ...templates.map((t) => ({
      key: t.id,
      label: t.name,
      choice: { kind: "template", templateId: t.id } as Choice,
      icon: Dumbbell,
    })),
    { key: "rest", label: "Rest day", choice: { kind: "rest" }, icon: BedDouble },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" data-testid="planned-workout">
        {choice.kind === "none"
          ? "No workout planned."
          : choice.kind === "rest"
            ? "Planned: rest day"
            : `Planned: ${templates.find((t) => t.id === choice.templateId)?.name ?? "workout"}`}
      </p>
      <ul className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2" aria-label="Workout options">
        {options.map((o) => {
          const active = sameChoice(choice, o.choice);
          const Icon = active ? Check : o.icon;
          return (
            <li key={o.key} className="min-w-0">
              <Button
                variant={active ? "default" : "outline"}
                aria-pressed={active}
                className="h-11 w-full min-w-0 justify-start px-3"
                onClick={() => choose(o.choice)}
              >
                <Icon aria-hidden />
                <span className="truncate">{o.label}</span>
              </Button>
            </li>
          );
        })}
      </ul>
      {templates.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No workout templates yet. Create one with your usual exercises, then plan it here.
        </p>
      )}
      {choice.kind !== "none" && (
        <Button
          variant="ghost"
          className={cn("h-11 self-start px-3 text-muted-foreground")}
          onClick={() => choose({ kind: "none" })}
        >
          <X aria-hidden /> Clear plan
        </Button>
      )}
    </div>
  );
}
