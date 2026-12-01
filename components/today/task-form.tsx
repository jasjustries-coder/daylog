"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Field, NativeSelect, NumberInput, TextInput, toNumberOrNull } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { taskSchema } from "@/lib/schemas/daily";
import type { Result } from "@/lib/services/result";
import { dbTimeToHm, normalizeHm } from "@/lib/time";
import { cn } from "@/lib/utils";

export type CategoryOption = { id: string; name: string; color: string | null };

type TaskValues = {
  title: string;
  category_id: string | null;
  priority: number;
  planned_start: string | null;
  planned_end: string | null;
  est_minutes: number | null;
};

/**
 * Task fields (FR-PLAN-1): title, category, priority P1–P3, optional 24-hour start/end and estimated minutes.
 * Used for Today's unplanned tasks, tomorrow's plan and task edits.
 */
export function TaskForm({
  categories,
  initial,
  submitLabel,
  idPrefix,
  showUnplanned = false,
  onSubmit,
  onSaved,
}: {
  categories: CategoryOption[];
  initial?: TaskValues | null;
  submitLabel: string;
  idPrefix: string;
  showUnplanned?: boolean;
  /** A queued (offline) add counts as saved. */
  onSubmit: (input: TaskValues, unplanned: boolean) => Promise<Result<unknown> | { ok: true; queued: true }>;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const [priority, setPriority] = useState(initial?.priority ?? 2);
  const [start, setStart] = useState(dbTimeToHm(initial?.planned_start) ?? "");
  const [end, setEnd] = useState(dbTimeToHm(initial?.planned_end) ?? "");
  const [est, setEst] = useState(initial?.est_minutes ? String(initial.est_minutes) : "");
  const [unplanned, setUnplanned] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const id = (name: string) => `${idPrefix}-${name}`;

  async function submit() {
    const timeErrors: Record<string, string> = {};
    const plannedStart = start.trim() ? normalizeHm(start) : null;
    const plannedEnd = end.trim() ? normalizeHm(end) : null;
    if (start.trim() && !plannedStart) timeErrors.planned_start = "Use 24-hour time like 09:30";
    if (end.trim() && !plannedEnd) timeErrors.planned_end = "Use 24-hour time like 17:00";
    const input = {
      title,
      category_id: categoryId || null,
      priority,
      planned_start: plannedStart,
      planned_end: plannedEnd,
      est_minutes: toNumberOrNull(est),
    };
    const parsed = taskSchema.safeParse(input);
    if (!parsed.success || Object.keys(timeErrors).length) {
      const zodErrors = parsed.success
        ? {}
        : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
      setErrors({ ...zodErrors, ...timeErrors });
      return;
    }
    setPending(true);
    try {
      const result = await onSubmit(parsed.data, unplanned);
      if (result.ok) {
        setErrors({});
        onSaved();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field id={id("title")} label="Task" error={errors.title}>
        <TextInput
          id={id("title")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus={!initial}
          maxLength={200}
          placeholder="What needs doing?"
          enterKeyHint="done"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id={id("category")} label="Category" error={errors.category_id}>
          <NativeSelect id={id("category")} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">None</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <fieldset className="flex min-w-0 flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Priority</legend>
          <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Priority">
            {[1, 2, 3].map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={priority === p}
                onClick={() => setPriority(p)}
                className={cn(
                  "h-11 rounded-lg border text-sm font-medium tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  priority === p ? "border-primary bg-primary text-primary-foreground" : "border-input",
                )}
              >
                P{p}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field id={id("start")} label="Start" error={errors.planned_start}>
          <NumberInput id={id("start")} value={start} onChange={(e) => setStart(e.target.value)} placeholder="09:00" />
        </Field>
        <Field id={id("end")} label="End" error={errors.planned_end}>
          <NumberInput id={id("end")} value={end} onChange={(e) => setEnd(e.target.value)} placeholder="10:30" />
        </Field>
        <Field id={id("est")} label="Est. min" error={errors.est_minutes}>
          <NumberInput id={id("est")} value={est} onChange={(e) => setEst(e.target.value)} placeholder="30" />
        </Field>
      </div>
      {showUnplanned && (
        <label htmlFor={id("unplanned")} className="flex min-h-11 items-center justify-between gap-3">
          <span className="flex flex-col">
            <span className="text-sm font-medium">Unplanned</span>
            <span className="text-xs text-muted-foreground">It came up today and was not in the plan.</span>
          </span>
          <Switch id={id("unplanned")} checked={unplanned} onCheckedChange={setUnplanned} />
        </label>
      )}
      <Button type="submit" className="h-11" disabled={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}
