"use client";

import { useState } from "react";
import { Field, TextInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { normalizeTimeInput } from "@/lib/meals";
import { loadSpendSchemas } from "@/lib/deferred";
import { paiseToInput, parseRupees } from "@/lib/spend";
import { cn } from "@/lib/utils";

export type SpendCategoryOption = { id: string; name: string; color: string | null };

export type SpendDraftValues = {
  amount_paise: number;
  category_id: string | null;
  note: string | null;
  time?: string;
};

/**
 * Spend form (FR-SPEND-1): amount on the decimal keypad (focused on open), category chips, optional note, and the
 * time when editing. A new spend preselects a category, so the quickest log is amount + Save.
 */
export function SpendForm({
  categories,
  initial,
  editing,
  onSubmit,
  onDelete,
  date,
}: {
  categories: SpendCategoryOption[];
  initial: { amountPaise: number | null; categoryId: string | null; note: string | null; time: string | null };
  editing: boolean;
  onSubmit: (values: SpendDraftValues) => Promise<{ ok: boolean; fieldErrors?: Record<string, string> }>;
  onDelete?: () => void;
  date?: string;
}) {
  const [amount, setAmount] = useState(initial.amountPaise === null ? "" : paiseToInput(initial.amountPaise));
  const [categoryId, setCategoryId] = useState<string | null>(initial.categoryId);
  const [note, setNote] = useState(initial.note ?? "");
  const [time, setTime] = useState(initial.time ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const paise = parseRupees(amount);
    if (paise === null) {
      setErrors({ amount_paise: "Enter an amount, like 250 or 249.50" });
      return;
    }
    const values: SpendDraftValues = {
      amount_paise: paise,
      category_id: categoryId,
      note: note.trim() || null,
      ...(editing ? { time: normalizeTimeInput(time) } : {}),
    };
    const { createSpendSchema, updateSpendSchema } = await loadSpendSchemas();
    const parsed = (editing ? updateSpendSchema : createSpendSchema).safeParse(values);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setPending(true);
    try {
      const result = await onSubmit(values);
      if (!result.ok && result.fieldErrors) setErrors(result.fieldErrors);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <Field id="spend-amount" label="Amount (₹)" error={errors.amount_paise}>
        <div className="relative">
          <span
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-2xl text-muted-foreground"
            aria-hidden
          >
            ₹
          </span>
          <TextInput
            id="spend-amount"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="0"
            autoFocus
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!!errors.amount_paise}
            className="h-14 pl-9 text-2xl font-semibold tabular-nums md:text-2xl"
          />
        </div>
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Category</legend>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categories yet. Add some in More → Spend categories.</p>
        ) : (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Category">
            {categories.map((c) => {
              const selected = c.id === categoryId;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-spend-category={c.name}
                  onClick={() => setCategoryId(c.id)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors",
                    "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                    selected ? "border-primary bg-primary/10 text-foreground" : "border-border hover:bg-muted",
                  )}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color ?? "#64748b" }}
                    aria-hidden
                  />
                  {c.name}
                </button>
              );
            })}
          </div>
        )}
        {errors.category_id && (
          <p role="alert" className="text-xs text-destructive">
            {errors.category_id}
          </p>
        )}
      </fieldset>

      <div className={cn("grid gap-3", editing && "grid-cols-[1fr_7rem]")}>
        <Field id="spend-note" label="Note (optional)" error={errors.note}>
          <TextInput
            id="spend-note"
            value={note}
            maxLength={500}
            placeholder="Auto to office"
            autoComplete="off"
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {editing && (
          <Field id="spend-time" label="Time (24 h)" error={errors.time} hint={date ? `Day of ${date}` : undefined}>
            <TextInput
              id="spend-time"
              inputMode="numeric"
              placeholder="13:30"
              autoComplete="off"
              maxLength={5}
              value={time}
              onChange={(e) => setTime(e.target.value)}
              onBlur={() => setTime((v) => normalizeTimeInput(v))}
              aria-invalid={!!errors.time}
            />
          </Field>
        )}
      </div>

      <div className="flex gap-2">
        {onDelete && (
          <Button type="button" variant="outline" className="h-11 flex-1" onClick={onDelete} disabled={pending}>
            Delete
          </Button>
        )}
        <Button type="submit" className="h-11 flex-[2]" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save" : "Save spend"}
        </Button>
      </div>
    </form>
  );
}
