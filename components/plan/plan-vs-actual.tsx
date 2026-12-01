import { formatStartDelta, type PlanVsActual } from "@/lib/plan-actual";
import { formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";

/**
 * Plan vs actual for one task (FR-TASK-5): planned vs tracked minutes and planned vs actual start.
 * Renders nothing when the task has neither a plan nor any tracked time.
 */
export function PlanVsActualSummary({ value, className }: { value: PlanVsActual; className?: string }) {
  const { plannedMinutes, trackedMinutes, plannedStart, actualStart, startDelta, running } = value;
  if (plannedMinutes === null && plannedStart === null && actualStart === null) return null;
  return (
    <table className={cn("w-full text-left text-sm tabular-nums", className)} data-testid="plan-vs-actual">
      <caption className="sr-only">Plan vs actual</caption>
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th scope="col" className="w-16 font-normal">
            <span className="sr-only">Measure</span>
          </th>
          <th scope="col" className="font-normal">
            Plan
          </th>
          <th scope="col" className="font-normal">
            Actual
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row" className="py-0.5 font-normal text-muted-foreground">
            Time
          </th>
          <td>{plannedMinutes !== null ? formatDuration(plannedMinutes) : "—"}</td>
          <td data-testid="actual-minutes">
            {actualStart ? formatDuration(trackedMinutes) : "—"}
            {running && <span className="text-primary"> + running</span>}
            {plannedMinutes !== null && trackedMinutes > 0 && (
              <span className="text-muted-foreground"> ({Math.round((trackedMinutes / plannedMinutes) * 100)}%)</span>
            )}
          </td>
        </tr>
        <tr>
          <th scope="row" className="py-0.5 font-normal text-muted-foreground">
            Start
          </th>
          <td>{plannedStart ?? "—"}</td>
          <td data-testid="actual-start">
            {actualStart ?? "—"}
            {startDelta !== null && <span className="text-muted-foreground"> ({formatStartDelta(startDelta)})</span>}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
