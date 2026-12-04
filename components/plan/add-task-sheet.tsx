"use client";

import { toast } from "sonner";
import { addTomorrowTask } from "@/components/offline/actions";
import { FormSheet } from "@/components/today/form-sheet";
import { TaskForm, type CategoryOption } from "@/components/today/task-form";
import type { SlotDefaults } from "@/lib/timeline";

/**
 * The add-task sheet of Plan tomorrow (FR-PLAN-1), shared by the list, its empty state and the timeline's free
 * slots. `defaults` pre-fill start, end and estimate (the next free slot, or the tapped one).
 */
export function AddTomorrowTaskSheet({
  open,
  onOpenChange,
  categories,
  defaults,
  idPrefix = "plan",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: CategoryOption[];
  defaults: SlotDefaults | null;
  idPrefix?: string;
}) {
  return (
    <FormSheet open={open} onOpenChange={onOpenChange} title="Add a task for tomorrow">
      <TaskForm
        key={defaults ? `${defaults.start}-${defaults.end}` : "untimed"}
        idPrefix={idPrefix}
        categories={categories}
        defaults={defaults}
        submitLabel="Add task"
        onSubmit={(input) => addTomorrowTask(input)}
        onSaved={() => {
          onOpenChange(false);
          toast.success("Task added");
        }}
      />
    </FormSheet>
  );
}
