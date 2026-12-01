"use client";

import { startTransition, useOptimistic, useState } from "react";
import { BedDouble, Check, Play, X } from "lucide-react";
import { toast } from "sonner";
import { setGymStatus } from "@/components/offline/actions";
import { Field } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { GymStatus } from "@/lib/schemas/workouts";
import type { TemplateOption } from "@/lib/templates";
import { cn } from "@/lib/utils";
import { BottomSheet } from "./bottom-sheet";
import { WorkoutTypePicker } from "./workout-type-picker";

type State = { status: GymStatus | null; reason: string | null };

const OPTIONS: { status: GymStatus; label: string; icon: typeof Check }[] = [
  { status: "went", label: "Went", icon: Check },
  { status: "skipped", label: "Skipped", icon: X },
  { status: "rest_day", label: "Rest day", icon: BedDouble },
];

const DONE_MESSAGE: Record<GymStatus, string> = {
  went: "Marked as went",
  skipped: "Marked as skipped",
  rest_day: "Marked as rest day",
};

const QUICK_REASONS = ["Tired", "Sick", "No time", "Travelling", "Sore"];

/** FR-GYM-1: one tap for went / rest day, skipped asks for a reason. Tap the active one again to clear it. */
export function GymStatusControls({
  dayId,
  status,
  reason,
  templates = [],
}: {
  dayId: string;
  status: GymStatus | null;
  reason: string | null;
  templates?: TemplateOption[];
}) {
  const [state, setOptimistic] = useOptimistic<State, State>({ status, reason }, (_, next) => next);
  const [skipOpen, setSkipOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);

  function save(next: State) {
    startTransition(async () => {
      setOptimistic(next);
      const result = await setGymStatus({ day_id: dayId, status: next.status, reason: next.reason });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(next.status ? DONE_MESSAGE[next.status] : "Gym status cleared");
    });
  }

  function choose(next: GymStatus) {
    if (state.status === next) return save({ status: null, reason: null });
    if (next === "skipped") return setSkipOpen(true);
    save({ status: next, reason: null });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Gym attendance">
        {OPTIONS.map(({ status: value, label, icon: Icon }) => {
          const active = state.status === value;
          return (
            <Button
              key={value}
              variant={active ? "default" : "outline"}
              aria-pressed={active}
              className={cn("h-11 min-w-0 px-2")}
              onClick={() => choose(value)}
            >
              <Icon aria-hidden className="hidden min-[400px]:max-sm:block" />
              <span className="truncate">{label}</span>
            </Button>
          );
        })}
      </div>
      {state.status === "skipped" && state.reason && (
        <p className="text-sm break-words text-muted-foreground">
          Reason: <span className="text-foreground">{state.reason}</span>
        </p>
      )}
      <Button className="h-11" onClick={() => setStartOpen(true)}>
        <Play aria-hidden /> Start workout
      </Button>

      <BottomSheet open={skipOpen} onOpenChange={setSkipOpen} title="Why skip today?">
        <SkipReasonForm
          initial={state.status === "skipped" ? state.reason : null}
          onSave={(r) => {
            setSkipOpen(false);
            save({ status: "skipped", reason: r });
          }}
        />
      </BottomSheet>
      <BottomSheet
        open={startOpen}
        onOpenChange={setStartOpen}
        title="Start workout"
        description={
          templates.length > 0
            ? "Pick a template or a type; the clock starts now."
            : "Pick a type; the clock starts now."
        }
      >
        <WorkoutTypePicker className="pb-2" templates={templates} />
      </BottomSheet>
    </div>
  );
}

function SkipReasonForm({ initial, onSave }: { initial: string | null; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState(initial ?? "");
  const [error, setError] = useState<string>();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const r = reason.trim();
        if (!r) return setError("Add a reason");
        if (r.length > 200) return setError("Keep it under 200 characters");
        onSave(r);
      }}
    >
      <div className="flex flex-wrap gap-2">
        {QUICK_REASONS.map((q) => (
          <Button key={q} type="button" variant="outline" className="h-11 px-3" onClick={() => setReason(q)}>
            {q}
          </Button>
        ))}
      </div>
      <Field id="skip-reason" label="Reason" error={error}>
        <Textarea
          id="skip-reason"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError(undefined);
          }}
          maxLength={200}
          rows={2}
          className="text-base"
        />
      </Field>
      <Button type="submit" className="h-11">
        Save
      </Button>
    </form>
  );
}
