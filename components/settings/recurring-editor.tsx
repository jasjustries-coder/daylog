"use client";

import { useState } from "react";
import { Repeat } from "lucide-react";
import { createRule, deleteRule, restoreRule, updateRule } from "@/app/(app)/settings/recurring/actions";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { describeRecurrence, patternFor, WEEKDAYS, type RecurrencePattern } from "@/lib/recurrence";
import { recurringRuleSchema } from "@/lib/schemas/planning";
import type { RecurringRule } from "@/lib/services/recurring";
import { dbTimeToHm, formatDuration, normalizeHm } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Field, NativeSelect, NumberInput, TextInput, toNumberOrNull } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

export type RuleCategory = { id: string; name: string; color: string | null };

const PATTERNS: { value: RecurrencePattern; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Weekly" },
];

/** Settings → Recurring (FR-PLAN-6): tasks that appear in every matching day's plan. */
export function RecurringEditor({ items, categories }: { items: RecurringRule[]; categories: RuleCategory[] }) {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  return (
    <LibraryEditor
      items={items}
      noun="Recurring task"
      actions={{ create: createRule, update: updateRule, remove: deleteRule, restore: restoreRule }}
      renderItem={(r) => {
        const category = r.category_id ? categoryById.get(r.category_id) : undefined;
        const start = dbTimeToHm(r.planned_start);
        return (
          <span className="flex min-w-0 flex-col" data-rule-title={r.title}>
            <span className="flex min-w-0 items-center gap-2">
              {category && (
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: category.color ?? "#64748b" }}
                  aria-hidden
                />
              )}
              <span className="truncate font-medium">{r.title}</span>
              {!r.active && <Badge variant="secondary">Paused</Badge>}
            </span>
            <span className="truncate text-sm text-muted-foreground tabular-nums">
              {[describeRecurrence(r.days_of_week), start, r.est_minutes ? `~${formatDuration(r.est_minutes)}` : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        );
      }}
      renderForm={(props) => <RuleForm {...props} categories={categories} />}
      empty={
        <EmptyState
          icon={Repeat}
          title="No recurring tasks yet"
          description="Add one, like “Stand-up, weekdays 10:00” or “Gym bag, Mon Wed Fri”."
        />
      }
    />
  );
}

function RuleForm({
  item,
  save,
  onSaved,
  categories,
}: FormRenderProps<RecurringRule> & { categories: RuleCategory[] }) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [categoryId, setCategoryId] = useState(item?.category_id ?? "");
  const [pattern, setPattern] = useState<RecurrencePattern>(item ? patternFor(item.days_of_week) : "daily");
  const [days, setDays] = useState<number[]>(
    item && patternFor(item.days_of_week) === "weekly" ? item.days_of_week : [],
  );
  const [start, setStart] = useState(dbTimeToHm(item?.planned_start) ?? "");
  const [est, setEst] = useState(item?.est_minutes ? String(item.est_minutes) : "");
  const [active, setActive] = useState(item?.active ?? true);
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  function toggleDay(dow: number) {
    setDays((d) => (d.includes(dow) ? d.filter((x) => x !== dow) : [...d, dow]));
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const plannedStart = start.trim() ? normalizeHm(start) : null;
        if (start.trim() && !plannedStart) {
          setErrors({ planned_start: "Use 24-hour time like 09:30" });
          return;
        }
        const input = {
          title,
          category_id: categoryId || null,
          pattern,
          days,
          planned_start: plannedStart,
          est_minutes: toNumberOrNull(est),
          active,
        };
        const parsed = recurringRuleSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="rule-title" label="Task" error={errors.title}>
        <TextInput
          id="rule-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus={!item}
          maxLength={200}
          placeholder="e.g. Stand-up"
        />
      </Field>
      <Field id="rule-category" label="Category" error={errors.category_id}>
        <NativeSelect id="rule-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">None</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Repeats</legend>
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Repeats">
          {PATTERNS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={pattern === p.value}
              onClick={() => setPattern(p.value)}
              className={cn(
                "h-11 rounded-lg border text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                pattern === p.value ? "border-primary bg-primary text-primary-foreground" : "border-input",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        {pattern === "weekly" && (
          <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days of the week">
            {WEEKDAYS.map((w) => {
              const on = days.includes(w.dow);
              return (
                <button
                  key={w.dow}
                  type="button"
                  aria-pressed={on}
                  aria-label={w.long}
                  onClick={() => toggleDay(w.dow)}
                  className={cn(
                    "h-11 min-w-0 rounded-lg border text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                  )}
                >
                  {w.short}
                </button>
              );
            })}
          </div>
        )}
        {errors.days && (
          <p role="alert" className="text-xs text-destructive">
            {errors.days}
          </p>
        )}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field id="rule-start" label="Start (optional)" error={errors.planned_start}>
          <NumberInput id="rule-start" value={start} onChange={(e) => setStart(e.target.value)} placeholder="09:00" />
        </Field>
        <Field id="rule-est" label="Est. min" error={errors.est_minutes}>
          <NumberInput id="rule-est" value={est} onChange={(e) => setEst(e.target.value)} placeholder="30" />
        </Field>
      </div>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="rule-active">Active</Label>
        <Switch id="rule-active" checked={active} onCheckedChange={setActive} />
      </div>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
