"use client";

import { startTransition, useOptimistic, useState } from "react";
import { CalendarPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteTask, restoreTask, updateTask } from "@/components/offline/actions";
import { EmptyState } from "@/components/empty-state";
import { AddTomorrowTaskSheet } from "@/components/plan/add-task-sheet";
import { FormSheet } from "@/components/today/form-sheet";
import { TaskForm, type CategoryOption } from "@/components/today/task-form";
import { Button } from "@/components/ui/button";
import type { Task } from "@/lib/services/tasks";
import { PRIORITY_LABEL, sortTasks } from "@/lib/tasks";
import { dbTimeToHm, formatDuration } from "@/lib/time";
import { nextFreeSlot, slotDefaults, type SlotDefaults } from "@/lib/timeline";
import { cn } from "@/lib/utils";

type Change = { type: "remove"; id: string } | { type: "add"; task: Task };

/**
 * Tomorrow's planned tasks (FR-PLAN-1): add in a bottom sheet (from the empty state, the button under the list
 * or the floating button on phones) with the next free slot as default times, edit, delete with a 5-second undo.
 */
export function TomorrowPlan({ tasks, categories }: { tasks: Task[]; categories: CategoryOption[] }) {
  const [optimistic, apply] = useOptimistic(tasks, (state: Task[], change: Change) =>
    change.type === "remove" ? state.filter((t) => t.id !== change.id) : [...state, change.task],
  );
  const [editing, setEditing] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<SlotDefaults | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const sorted = sortTasks(optimistic);
  const estTotal = sorted.reduce((sum, t) => sum + (t.est_minutes ?? 0), 0);

  function openEditor(task: Task) {
    setEditing(task);
    setOpen(true);
  }

  function openAdd() {
    setAdding(slotDefaults(nextFreeSlot(optimistic)));
    setAddOpen(true);
  }

  function remove(task: Task) {
    startTransition(async () => {
      apply({ type: "remove", id: task.id });
      const result = await deleteTask(task.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast("Task deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              apply({ type: "add", task });
              const restored = await restoreTask(task.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {sorted.length === 0 ? (
        // The whole card opens the add sheet; the button inside is the keyboard and screen-reader target.
        <div
          className="cursor-pointer rounded-xl transition-colors hover:bg-muted/50"
          data-testid="plan-empty"
          onClick={openAdd}
        >
          <EmptyState
            icon={CalendarPlus}
            title="Nothing planned for tomorrow yet"
            description="Add 3–5 tasks with a time and a category. It takes two minutes."
          >
            <Button
              className="mt-1 h-11 px-4"
              onClick={(e) => {
                e.stopPropagation();
                openAdd();
              }}
            >
              <Plus aria-hidden /> Add task
            </Button>
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {sorted.length} {sorted.length === 1 ? "task" : "tasks"}
            {estTotal > 0 && ` · ${formatDuration(estTotal)} estimated`}
          </p>
          <ul className="flex flex-col gap-2" aria-label="Tomorrow's tasks">
            {sorted.map((t) => {
              const category = t.category_id ? categoryById.get(t.category_id) : undefined;
              const start = dbTimeToHm(t.planned_start);
              const end = dbTimeToHm(t.planned_end);
              return (
                <li
                  key={t.id}
                  className="flex min-w-0 items-center gap-1 rounded-xl bg-card py-1 pl-4 ring-1 ring-foreground/10"
                >
                  <div className="min-w-0 flex-1 py-1">
                    <p className="truncate font-medium">{t.title}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      {start && (
                        <span className="tabular-nums">
                          {start}
                          {end ? `–${end}` : ""}
                        </span>
                      )}
                      {category && (
                        <span className="flex min-w-0 items-center gap-1">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: category.color ?? "#64748b" }}
                            aria-hidden
                          />
                          <span className="max-w-24 truncate">{category.name}</span>
                        </span>
                      )}
                      <span className="font-medium">{PRIORITY_LABEL[t.priority] ?? `P${t.priority}`}</span>
                      {t.est_minutes && <span className="tabular-nums">~{formatDuration(t.est_minutes)}</span>}
                      {t.carry_count > 0 && <span>Carried ×{t.carry_count}</span>}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="size-11"
                    aria-label={`Edit ${t.title}`}
                    onClick={() => openEditor(t)}
                  >
                    <Pencil aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    className="size-11 text-muted-foreground hover:text-destructive"
                    aria-label={`Delete ${t.title}`}
                    onClick={() => remove(t)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button variant="outline" className="h-11" onClick={openAdd}>
            <Plus aria-hidden /> Add task
          </Button>
        </>
      )}
      {/* Main action in thumb reach on phones and tablets (FR-MOB-4): floats above the tab bar. */}
      <Button
        className={cn(
          "fixed right-[max(1rem,env(safe-area-inset-right))] z-40 h-14 rounded-full px-5 text-base shadow-lg lg:hidden",
          "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))]",
        )}
        data-testid="plan-add-fab"
        onClick={openAdd}
      >
        <Plus className="size-5" aria-hidden /> Add task
      </Button>
      <AddTomorrowTaskSheet open={addOpen} onOpenChange={setAddOpen} categories={categories} defaults={adding} />
      <FormSheet open={open} onOpenChange={setOpen} title="Edit task">
        {editing && (
          <TaskForm
            key={editing.id}
            idPrefix="plan-edit"
            categories={categories}
            initial={editing}
            submitLabel="Save changes"
            onSubmit={(input) => updateTask(editing.id, input)}
            onSaved={() => {
              setOpen(false);
              toast.success("Task saved");
            }}
          />
        )}
      </FormSheet>
    </div>
  );
}
