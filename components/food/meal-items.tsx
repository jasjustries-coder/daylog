"use client";

import { startTransition, useState } from "react";
import Link from "next/link";
import { Apple, BookmarkPlus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addItemAction,
  deleteItemAction,
  restoreItemAction,
  saveItemToFoodsAction,
  updateItemAction,
} from "@/components/offline/actions";
import { EmptyState } from "@/components/empty-state";
import { Field, NumberInput, TextInput, numberToString, toNumberOrNull } from "@/components/settings/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SCALES } from "@/lib/meals";
import { mealItemSchema } from "@/lib/schemas/meals";
import type { Food } from "@/lib/services/libraries";
import type { MealItem } from "@/lib/services/meals";
import { cn } from "@/lib/utils";
import { deleteWithUndo } from "./undo";

export type ItemChange = { type: "upsert"; item: MealItem } | { type: "remove"; id: string };

const n1 = (v: number) => String(Math.round(v * 10) / 10);

function macros(i: { protein_g: number; carbs_g: number | null; fat_g: number | null }) {
  return [
    `P ${n1(i.protein_g)} g`,
    i.carbs_g != null && `C ${n1(i.carbs_g)} g`,
    i.fat_g != null && `F ${n1(i.fat_g)} g`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** One item: name, macros, kcal, and the ×0.5 / ×1 / ×1.5 / ×2 scale buttons (FR-FOOD-2/3). */
export function ItemRow({
  item,
  onScale,
  onEdit,
}: {
  item: MealItem;
  onScale: (factor: number) => void;
  onEdit: () => void;
}) {
  const saving = item.id.startsWith("temp-");
  return (
    <li
      className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10"
      data-testid="meal-item"
      aria-busy={saving}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{item.name}</p>
          <p className="truncate text-sm text-muted-foreground tabular-nums">
            {item.quantity !== 1 && <span>×{n1(item.quantity)} · </span>}
            {macros(item)}
          </p>
        </div>
        <p className="shrink-0 text-right tabular-nums">
          <span className="text-lg font-semibold" data-testid="meal-item-kcal">
            {Math.round(item.kcal)}
          </span>
          <span className="text-sm text-muted-foreground"> kcal</span>
        </p>
        <Button
          variant="ghost"
          className="-my-1 size-11"
          aria-label={`Edit ${item.name}`}
          disabled={saving}
          onClick={onEdit}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      <div role="group" aria-label={`Scale ${item.name}`} className="grid grid-cols-4 gap-1">
        {SCALES.map((s) => {
          const active = item.quantity === s;
          return (
            <button
              key={s}
              type="button"
              disabled={saving}
              aria-pressed={active}
              onClick={() => onScale(s)}
              className={cn(
                "h-11 rounded-lg text-sm font-medium tabular-nums ring-1 ring-foreground/10 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50",
                active ? "bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              ×{s}
            </button>
          );
        })}
      </div>
    </li>
  );
}

/** Add a custom item, or edit one (with Save to My Foods and Delete). Protein and kcal required (FR-FOOD-2). */
export function ItemForm({
  mealId,
  item,
  applyChange,
  onDone,
}: {
  mealId: string;
  item: MealItem | null;
  applyChange: (change: ItemChange) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [quantity, setQuantity] = useState(numberToString(item?.quantity ?? 1));
  const [kcal, setKcal] = useState(numberToString(item?.kcal));
  const [protein, setProtein] = useState(numberToString(item?.protein_g));
  const [carbs, setCarbs] = useState(numberToString(item?.carbs_g));
  const [fat, setFat] = useState(numberToString(item?.fat_g));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit() {
    const input = {
      name,
      quantity: toNumberOrNull(quantity) ?? undefined,
      kcal: toNumberOrNull(kcal) ?? undefined,
      protein_g: toNumberOrNull(protein) ?? undefined,
      carbs_g: toNumberOrNull(carbs),
      fat_g: toNumberOrNull(fat),
    };
    const parsed = mealItemSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setPending(true);
    try {
      const result = item ? await updateItemAction(item.id, input) : await addItemAction(mealId, input);
      if (result.ok) {
        toast.success(item ? "Item saved" : `Added ${input.name.trim()}`);
        onDone();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  function remove() {
    if (!item) return;
    onDone();
    startTransition(async () => {
      applyChange({ type: "remove", id: item.id });
      await deleteWithUndo({
        message: `${item.name} removed`,
        remove: () => deleteItemAction(item.id),
        restore: () => restoreItemAction(item.id),
      });
    });
  }

  async function saveToFoods() {
    if (!item) return;
    const result = await saveItemToFoodsAction(item.id);
    if (result.ok) toast.success(`Saved “${result.data.name}” to My Foods`);
    else toast.error(result.error);
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field id="item-name" label="Name" error={errors.name}>
        <TextInput
          id="item-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus={!item}
          maxLength={80}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="item-quantity" label="Quantity" error={errors.quantity} hint="Servings">
          <NumberInput id="item-quantity" decimal value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field id="item-kcal" label="kcal" error={errors.kcal}>
          <NumberInput id="item-kcal" decimal value={kcal} onChange={(e) => setKcal(e.target.value)} />
        </Field>
        <Field id="item-protein" label="Protein (g)" error={errors.protein_g}>
          <NumberInput id="item-protein" decimal value={protein} onChange={(e) => setProtein(e.target.value)} />
        </Field>
        <Field id="item-carbs" label="Carbs (g, optional)" error={errors.carbs_g}>
          <NumberInput id="item-carbs" decimal value={carbs} onChange={(e) => setCarbs(e.target.value)} />
        </Field>
        <Field id="item-fat" label="Fat (g, optional)" error={errors.fat_g}>
          <NumberInput id="item-fat" decimal value={fat} onChange={(e) => setFat(e.target.value)} />
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">kcal and macros are the totals for this quantity.</p>
      <Button type="submit" className="h-11" disabled={pending}>
        {item ? "Save" : "Add item"}
      </Button>
      {item && (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-11 gap-2" onClick={() => void saveToFoods()}>
            <BookmarkPlus aria-hidden /> Save to My Foods
          </Button>
          <Button type="button" variant="destructive" className="h-11 gap-2" onClick={remove}>
            <Trash2 aria-hidden /> Remove
          </Button>
        </div>
      )}
    </form>
  );
}

/** Search My Foods (most used first); one tap adds a copy of the values. */
export function FoodPicker({ foods, onPick }: { foods: Food[]; onPick: (food: Food) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = q ? foods.filter((f) => f.name.toLowerCase().includes(q)) : foods;
  if (foods.length === 0) {
    return (
      <EmptyState
        icon={Apple}
        title="My Foods is empty"
        description="Save an item from a meal, or add foods you eat often in Settings."
        action={{ href: "/settings/foods", label: "Add foods" }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-3 pb-2">
      <TextInput
        type="search"
        placeholder="Search My Foods"
        aria-label="Search My Foods"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        enterKeyHint="search"
      />
      {matches.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          No match. Add it as a custom item, or{" "}
          <Link href="/settings/foods" className="underline">
            save it in My Foods
          </Link>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="My Foods">
          {matches.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onPick(f)}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{f.name}</span>
                    {f.is_combo && <Badge variant="secondary">Meal</Badge>}
                  </span>
                  <span className="truncate text-sm text-muted-foreground tabular-nums">
                    {[f.serving_desc, `P ${n1(f.protein_g)} g`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="font-semibold">{Math.round(f.kcal)}</span>
                  <span className="text-sm text-muted-foreground"> kcal</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
