"use client";

import { startTransition, useOptimistic, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { updateTask } from "@/app/(app)/_actions/daily";
import { rescheduleTask } from "@/app/(app)/plan/actions";
import { EmptyState } from "@/components/empty-state";
import { FormSheet } from "@/components/today/form-sheet";
import { TaskForm, type CategoryOption } from "@/components/today/task-form";
import type { Task } from "@/lib/services/tasks";
import {
  blockSpan,
  layoutBlocks,
  moveSpan,
  resizeSpan,
  SLOT_MINUTES,
  timelineLabel,
  timelineRange,
  toTaskTime,
  type Span,
} from "@/lib/timeline";
import { cn } from "@/lib/utils";

const SLOT_PX = 32;
const PX_PER_MIN = SLOT_PX / SLOT_MINUTES;
const DESKTOP_QUERY = "(min-width: 1024px) and (pointer: fine)";

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Drag to move / resize only with a mouse on wide screens; phones and tablets tap to edit. */
function useDesktopDrag(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

type Drag = { id: string; mode: "move" | "resize"; startY: number; origin: Span; span: Span };
type Move = { id: string; span: Span };

/**
 * Time-block view of the planned day (FR-PLAN-5): a vertical 30-minute grid with each timed task as a block.
 * Tap a block to edit it; on desktop drag a block to move it or its bottom edge to resize (15-minute snap).
 */
export function PlanTimeline({ tasks, categories }: { tasks: Task[]; categories: CategoryOption[] }) {
  const desktop = useDesktopDrag();
  const [optimistic, applyMove] = useOptimistic(tasks, (state: Task[], m: Move) =>
    state.map((t) =>
      t.id === m.id ? { ...t, planned_start: toTaskTime(m.span.start), planned_end: toTaskTime(m.span.end) } : t,
    ),
  );
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const spans = optimistic.flatMap((t) => {
    const span = blockSpan(t);
    return span ? [{ ...span, item: t }] : [];
  });
  const untimed = optimistic.length - spans.length;
  const range = timelineRange(spans);
  const placed = layoutBlocks(spans);
  const height = (range.end - range.start) * PX_PER_MIN;
  const hours: number[] = [];
  for (let m = range.start; m <= range.end; m += 60) hours.push(m);
  const slots: number[] = [];
  for (let m = range.start; m < range.end; m += SLOT_MINUTES) slots.push(m);

  function save(id: string, span: Span) {
    startTransition(async () => {
      applyMove({ id, span });
      const result = await rescheduleTask(id, {
        planned_start: toTaskTime(span.start),
        planned_end: toTaskTime(span.end),
      });
      if (!result.ok) toast.error(result.error);
      else toast.success(`Moved to ${timelineLabel(span.start)}–${timelineLabel(span.end)}`);
    });
  }

  function onPointerDown(e: PointerEvent<HTMLElement>, id: string, origin: Span, mode: Drag["mode"]) {
    if (!desktop || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragged.current = false;
    setDrag({ id, mode, startY: e.clientY, origin, span: origin });
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    if (!drag) return;
    const delta = (e.clientY - drag.startY) / PX_PER_MIN;
    if (Math.abs(e.clientY - drag.startY) > 4) dragged.current = true;
    const span = drag.mode === "move" ? moveSpan(drag.origin, delta, range) : resizeSpan(drag.origin, delta, range.end);
    if (span.start !== drag.span.start || span.end !== drag.span.end) setDrag({ ...drag, span });
  }

  function onPointerUp() {
    if (!drag) return;
    const { id, span, origin } = drag;
    setDrag(null);
    if (span.start !== origin.start || span.end !== origin.end) save(id, span);
  }

  if (spans.length === 0) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="No times planned yet"
        description="Give tasks a start time and they show up here as blocks."
        className="py-3"
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        {desktop ? "Drag a block to move it, or its bottom edge to resize." : "Tap a block to change its time."}
        {untimed > 0 && ` ${untimed} ${untimed === 1 ? "task has" : "tasks have"} no time.`}
      </p>
      <div className="relative flex select-none" style={{ height }} data-testid="plan-timeline">
        <div className="relative w-12 shrink-0" aria-hidden>
          {hours.map((m) => (
            <span
              key={m}
              className="absolute right-2 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
              style={{ top: (m - range.start) * PX_PER_MIN }}
            >
              {timelineLabel(m)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 border-l">
          {slots.map((m) => (
            <div
              key={m}
              aria-hidden
              className={cn(
                "absolute inset-x-0 border-t",
                m % 60 === 0 ? "border-border" : "border-border/40 border-dashed",
              )}
              style={{ top: (m - range.start) * PX_PER_MIN }}
            />
          ))}
          <ol aria-label="Planned time blocks">
            {placed.map(({ item: t, start, end, lane, lanes }) => {
              const live = drag?.id === t.id ? drag.span : { start, end };
              const category = t.category_id ? categoryById.get(t.category_id) : undefined;
              const label = `${timelineLabel(live.start)}–${timelineLabel(live.end)}`;
              const short = live.end - live.start < 45;
              return (
                <li
                  key={t.id}
                  className="absolute px-0.5"
                  style={{
                    top: (live.start - range.start) * PX_PER_MIN,
                    height: (live.end - live.start) * PX_PER_MIN,
                    left: `${(lane / lanes) * 100}%`,
                    width: `${100 / lanes}%`,
                  }}
                  data-block-id={t.id}
                >
                  <button
                    type="button"
                    aria-label={`${t.title}, ${label}`}
                    onClick={() => {
                      if (dragged.current) {
                        dragged.current = false;
                        return;
                      }
                      setEditing(t);
                    }}
                    onPointerDown={(e) => onPointerDown(e, t.id, { start, end }, "move")}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={() => setDrag(null)}
                    className={cn(
                      "flex size-full min-w-0 overflow-hidden rounded-md border-l-4 bg-primary/10 px-2 text-left text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      short ? "items-center gap-1.5" : "flex-col py-1",
                      desktop && "cursor-grab active:cursor-grabbing",
                      drag?.id === t.id && "z-10 shadow-lg ring-2 ring-primary/60",
                      (t.status === "done" || t.status === "skipped") && "opacity-60",
                    )}
                    style={{ borderLeftColor: category?.color ?? "var(--primary)" }}
                  >
                    <span className="min-w-0 truncate font-medium">{t.title}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{label}</span>
                  </button>
                  {desktop && (
                    <span
                      aria-hidden
                      className="absolute inset-x-1 bottom-0 h-2 cursor-ns-resize rounded-b-md hover:bg-primary/30"
                      data-resize-handle
                      onPointerDown={(e) => onPointerDown(e, t.id, { start, end }, "resize")}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={() => setDrag(null)}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <FormSheet open={!!editing} onOpenChange={(open) => !open && setEditing(null)} title="Edit time block">
        {editing && (
          <TaskForm
            key={editing.id}
            idPrefix="block-edit"
            categories={categories}
            initial={editing}
            submitLabel="Save changes"
            onSubmit={(input) => updateTask(editing.id, input)}
            onSaved={() => {
              setEditing(null);
              toast.success("Task saved");
            }}
          />
        )}
      </FormSheet>
    </div>
  );
}
