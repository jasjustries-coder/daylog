"use client";

import {
  startTransition,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { rescheduleTask, updateTask } from "@/components/offline/actions";
import { AddTomorrowTaskSheet } from "@/components/plan/add-task-sheet";
import { FormSheet } from "@/components/today/form-sheet";
import { TaskForm, type CategoryOption } from "@/components/today/task-form";
import type { Task } from "@/lib/services/tasks";
import {
  blockSpan,
  layoutBlocks,
  moveSpan,
  resizeSpan,
  SLOT_MINUTES,
  slotDefaults,
  type SlotDefaults,
  timelineLabel,
  timelineRange,
  toTaskTime,
  type Span,
} from "@/lib/timeline";
import { cn } from "@/lib/utils";

/**
 * One 30-minute row is 32 px with a mouse and 44 px on touch screens (PRD §6: tap targets ≥ 44 px), set in CSS
 * (`--slot-px` on the grid) so the server render and the first paint already have the right height. Dragging is
 * mouse-only (fine pointer), where a row is always 32 px, so the drag maths can use the constant.
 */
const FINE_SLOT_PX = 32;
const PX_PER_MIN = FINE_SLOT_PX / SLOT_MINUTES;
const DESKTOP_QUERY = "(min-width: 1024px) and (pointer: fine)";

/** CSS length for `minutes` of the grid: rows of `--slot-px`. */
function px(minutes: number): string {
  return `calc(var(--slot-px) * ${minutes / SLOT_MINUTES})`;
}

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
 * Tap (or click, or focus and press Enter on) a free slot to add a task there; arrow keys move between slots.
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
  const [adding, setAdding] = useState<SlotDefaults | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [focusedSlot, setFocusedSlot] = useState<number | null>(null);
  const slotRefs = useRef(new Map<number, HTMLButtonElement>());
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const spans = optimistic.flatMap((t) => {
    const span = blockSpan(t);
    return span ? [{ ...span, item: t }] : [];
  });
  const untimed = optimistic.length - spans.length;
  const range = timelineRange(spans);
  const placed = layoutBlocks(spans);
  const hours: number[] = [];
  for (let m = range.start; m <= range.end; m += 60) hours.push(m);
  const slots: number[] = [];
  for (let m = range.start; m < range.end; m += SLOT_MINUTES) slots.push(m);
  // Free slots: no block overlaps them. One of them is in the tab order (roving focus).
  const free = slots.filter((m) => !spans.some((s) => s.start < m + SLOT_MINUTES && s.end > m));
  const tabSlot = focusedSlot !== null && free.includes(focusedSlot) ? focusedSlot : free[0];

  function openSlot(m: number) {
    setAdding(slotDefaults({ start: m, end: m + SLOT_MINUTES }));
    setAddOpen(true);
  }

  function onSlotKey(e: KeyboardEvent<HTMLButtonElement>, m: number) {
    const i = free.indexOf(m);
    const next =
      e.key === "ArrowDown"
        ? free[i + 1]
        : e.key === "ArrowUp"
          ? free[i - 1]
          : e.key === "Home"
            ? free[0]
            : e.key === "End"
              ? free[free.length - 1]
              : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setFocusedSlot(next);
    slotRefs.current.get(next)?.focus();
  }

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

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        {spans.length === 0 && "No times planned yet. "}
        {desktop
          ? "Click a free slot to add a task. Drag a block to move it, or its bottom edge to resize."
          : "Tap a free slot to add a task, or a block to change its time."}
        {untimed > 0 && ` ${untimed} ${untimed === 1 ? "task has" : "tasks have"} no time.`}
      </p>
      <div
        className="relative flex select-none [--slot-px:32px] pointer-coarse:[--slot-px:44px]"
        style={{ height: px(range.end - range.start) }}
        data-testid="plan-timeline"
      >
        <div className="relative w-12 shrink-0" aria-hidden>
          {hours.map((m) => (
            <span
              key={m}
              className="absolute right-2 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
              style={{ top: px(m - range.start) }}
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
              style={{ top: px(m - range.start) }}
            />
          ))}
          <div role="group" aria-label="Free time slots">
            {free.map((m) => {
              const label = `${timelineLabel(m)}–${timelineLabel(m + SLOT_MINUTES)}`;
              return (
                <button
                  key={m}
                  ref={(el) => {
                    if (el) slotRefs.current.set(m, el);
                    else slotRefs.current.delete(m);
                  }}
                  type="button"
                  tabIndex={m === tabSlot ? 0 : -1}
                  aria-label={`Free slot ${label}`}
                  data-slot-start={timelineLabel(m)}
                  onClick={() => openSlot(m)}
                  onFocus={() => setFocusedSlot(m)}
                  onKeyDown={(e) => onSlotKey(e, m)}
                  className="group absolute inset-x-0 flex items-center gap-1 rounded-md px-2 text-xs text-primary outline-none hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:ring-3 focus-visible:ring-ring/50"
                  style={{ top: px(m - range.start), height: px(SLOT_MINUTES) }}
                >
                  <span className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Plus className="size-3.5" aria-hidden /> {timelineLabel(m)}
                  </span>
                </button>
              );
            })}
          </div>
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
                    top: px(live.start - range.start),
                    height: px(live.end - live.start),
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
      <AddTomorrowTaskSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        categories={categories}
        defaults={adding}
        idPrefix="slot-add"
      />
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
