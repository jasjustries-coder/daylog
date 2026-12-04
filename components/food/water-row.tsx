"use client";

import { startTransition, useMemo, useOptimistic } from "react";
import Link from "next/link";
import { Droplet, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { addWaterAction } from "@/components/offline/actions";
import { usePendingOps } from "@/components/offline/sync";
import { Button } from "@/components/ui/button";
import type { DaySettings } from "@/lib/day";
import { overlayWater } from "@/lib/offline-overlay";
import { WATER_STEP_ML, applyWater, waterPercent } from "@/lib/water";

/** FR-FOOD-6: water on Today's Food card. Each tap is optimistic; a failed save rolls back with a toast. */
export function WaterRow({
  dayId,
  ml,
  targetMl,
  date,
  settings,
}: {
  dayId: string;
  ml: number;
  targetMl: number | null;
  /** Today's date and settings, so quick-add taps queued offline count here too. */
  date?: string;
  settings?: DaySettings;
}) {
  const ops = usePendingOps();
  const base = useMemo(() => overlayWater(ml, ops, { dayId, date, settings }), [ml, ops, dayId, date, settings]);
  const [shown, apply] = useOptimistic(base, (state: number, delta: number) => applyWater(state, delta));
  const pct = waterPercent(shown, targetMl);

  function change(delta: number) {
    startTransition(async () => {
      apply(delta);
      const result = await addWaterAction(dayId, delta);
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Water">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Droplet className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm text-muted-foreground">Water</span>
          <span className="truncate tabular-nums">
            <span className="text-lg font-semibold" data-testid="water-ml">
              {shown}
            </span>
            <span className="text-sm text-muted-foreground">{targetMl ? ` / ${targetMl}` : ""} ml</span>
          </span>
        </div>
        <Button
          variant="outline"
          className="size-11 shrink-0"
          aria-label={`Remove ${WATER_STEP_ML} ml water`}
          disabled={shown <= 0}
          onClick={() => change(-WATER_STEP_ML)}
        >
          <Minus aria-hidden />
        </Button>
        <Button
          className="h-11 shrink-0 px-3"
          aria-label={`Add ${WATER_STEP_ML} ml water`}
          onClick={() => change(WATER_STEP_ML)}
        >
          <Plus aria-hidden /> {WATER_STEP_ML} ml
        </Button>
      </div>
      {targetMl ? (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Water against target"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          <Link href="/settings/profile" className="underline underline-offset-4">
            Set a daily water target
          </Link>{" "}
          to see progress.
        </p>
      )}
    </div>
  );
}
