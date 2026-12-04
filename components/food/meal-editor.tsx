"use client";

import { startTransition, useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookmarkPlus, ChevronLeft, Plus, ScanBarcode, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addFoodAction,
  deleteMealAction,
  purgeMealAction,
  restoreMealAction,
  saveComboAction,
  scaleItemAction,
  updateMealAction,
} from "@/components/offline/actions";
import { Field, NativeSelect, TextInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  MEAL_TYPE_LABEL,
  MEAL_TYPES,
  normalizeTimeInput,
  perServing,
  scaleNutrition,
  sumNutrition,
  type MealType,
} from "@/lib/meals";
import { updateMealSchema } from "@/lib/schemas/meals";
import type { Food } from "@/lib/services/libraries";
import type { Meal, MealItem } from "@/lib/services/meals";
import type { SignedPhoto } from "@/lib/services/photos";
import { BottomSheet } from "./bottom-sheet";
import { FoodSearch } from "./food-search";
import { usePendingOps } from "@/components/offline/sync";
import { overlayMealItems } from "@/lib/offline-overlay";
import { FoodPicker, ItemForm, ItemRow, type ItemChange } from "./meal-items";
import { MealPhotos } from "./meal-photos";
import { PhotoSuggestions } from "./photo-suggestions";
import { deleteWithUndo } from "./undo";

function fmt(n: number | null) {
  return n == null ? "–" : String(Math.round(n * 10) / 10);
}

/** The meal screen (FR-FOOD-1–3). Taps update instantly (useOptimistic); server actions refresh the data. */
export function MealEditor({
  meal,
  date,
  time,
  items,
  photos,
  foods,
  photoAi = false,
}: {
  meal: Meal;
  date: string;
  time: string | null;
  items: MealItem[];
  photos: SignedPhoto[];
  foods: Food[];
  /** Photo suggestions are set up and switched on (FR-FOOD-8). */
  photoAi?: boolean;
}) {
  const router = useRouter();
  // Items added or changed offline stay visible until they sync (FR-MOB-7).
  const ops = usePendingOps();
  const shownItems = useMemo(
    () =>
      overlayMealItems(items, ops, meal.id, (input, op) => ({
        id: op.id,
        user_id: meal.user_id,
        meal_id: meal.id,
        food_id: null,
        name: typeof input.name === "string" ? input.name.trim() : "",
        quantity: typeof input.quantity === "number" ? input.quantity : 1,
        kcal: typeof input.kcal === "number" ? input.kcal : 0,
        protein_g: typeof input.protein_g === "number" ? input.protein_g : 0,
        carbs_g: typeof input.carbs_g === "number" ? input.carbs_g : null,
        fat_g: typeof input.fat_g === "number" ? input.fat_g : null,
        created_at: op.at,
        updated_at: null,
        deleted_at: null,
      })),
    [items, ops, meal.id, meal.user_id],
  );
  const [optimistic, applyChange] = useOptimistic(shownItems, (state: MealItem[], change: ItemChange) => {
    if (change.type === "remove") return state.filter((i) => i.id !== change.id);
    const exists = state.some((i) => i.id === change.item.id);
    return exists ? state.map((i) => (i.id === change.item.id ? change.item : i)) : [...state, change.item];
  });
  const [sheet, setSheet] = useState<null | "foods" | "search" | "custom" | "combo" | { edit: MealItem }>(null);
  const totals = sumNutrition(optimistic);
  const type = meal.type as MealType;
  const backHref = "/";

  function addFood(food: Food) {
    setSheet(null);
    startTransition(async () => {
      applyChange({
        type: "upsert",
        item: {
          ...scaleNutrition(food, 1),
          id: `temp-${food.id}-${Date.now()}`,
          user_id: meal.user_id,
          meal_id: meal.id,
          food_id: food.id,
          name: food.name,
          quantity: 1,
          created_at: new Date().toISOString(),
          updated_at: null,
          deleted_at: null,
        },
      });
      const result = await addFoodAction(meal.id, food.id, 1);
      if (!result.ok) toast.error(result.error);
      else toast.success(`Added ${food.name}`);
    });
  }

  function scale(item: MealItem, factor: number) {
    if (item.quantity === factor) return;
    startTransition(async () => {
      applyChange({ type: "upsert", item: { ...item, ...scaleNutrition(perServing(item), factor), quantity: factor } });
      const result = await scaleItemAction(item.id, factor);
      if (!result.ok) toast.error(result.error);
    });
  }

  async function deleteMeal() {
    await deleteWithUndo({
      message: "Meal deleted",
      remove: () => deleteMealAction(meal.id),
      restore: () => restoreMealAction(meal.id),
      purge: () => purgeMealAction(meal.id),
      onRemoved: () => router.replace(backHref),
      onRestored: () => toast.success("Meal restored"),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link
          href={backHref}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start px-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden /> Today
        </Link>
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{MEAL_TYPE_LABEL[type] ?? "Meal"}</h1>
          <p className="shrink-0 text-sm text-muted-foreground tabular-nums">{time ?? ""}</p>
        </div>
      </div>

      <MealPhotos mealId={meal.id} userId={meal.user_id} photos={photos} />
      {photoAi && <PhotoSuggestions mealId={meal.id} photos={photos} />}

      <section aria-label="Meal totals" className="grid grid-cols-4 gap-2 rounded-xl bg-muted/50 p-3 text-center">
        {(
          [
            ["kcal", totals.kcal],
            ["protein g", totals.protein_g],
            ["carbs g", totals.carbs_g],
            ["fat g", totals.fat_g],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <p className="text-xl font-semibold tabular-nums" data-testid={`meal-total-${label.split(" ")[0]}`}>
              {fmt(value)}
            </p>
            <p className="truncate text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="items-title" className="flex flex-col gap-3">
        <h2 id="items-title" className="text-base font-semibold">
          Items
        </h2>
        {optimistic.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing logged yet. Pick from My Foods or add a custom item with its kcal and protein.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {optimistic.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                onScale={(f) => scale(item, f)}
                onEdit={() => setSheet({ edit: item })}
              />
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button className="h-11 gap-2" onClick={() => setSheet("foods")}>
            <Search aria-hidden /> My Foods
          </Button>
          <Button variant="outline" className="h-11 gap-2" onClick={() => setSheet("custom")}>
            <Plus aria-hidden /> Custom item
          </Button>
          <Button variant="outline" className="col-span-2 h-11 gap-2" onClick={() => setSheet("search")}>
            <ScanBarcode aria-hidden /> Search foods or barcode
          </Button>
        </div>
      </section>

      <MealDetailsForm meal={meal} time={time} date={date} />

      <div className="flex flex-col gap-2">
        <Button
          variant="outline"
          className="h-11 gap-2"
          disabled={optimistic.length === 0}
          onClick={() => setSheet("combo")}
        >
          <BookmarkPlus aria-hidden /> Save whole meal as combo
        </Button>
        <Button variant="destructive" className="h-11 gap-2" onClick={() => void deleteMeal()}>
          <Trash2 aria-hidden /> Delete meal
        </Button>
      </div>

      <BottomSheet
        open={sheet === "foods"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="My Foods"
        description="One tap adds a copy. Scale it on the item."
      >
        <FoodPicker foods={foods} onPick={addFood} />
      </BottomSheet>
      <BottomSheet
        open={sheet === "search"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Search foods"
        description="My Foods first, then Open Food Facts."
      >
        <FoodSearch mealId={meal.id} onAdded={() => setSheet(null)} />
      </BottomSheet>
      <BottomSheet open={sheet === "custom"} onOpenChange={(o) => !o && setSheet(null)} title="Custom item">
        <ItemForm mealId={meal.id} item={null} applyChange={applyChange} onDone={() => setSheet(null)} />
      </BottomSheet>
      <BottomSheet
        open={typeof sheet === "object" && sheet !== null}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Edit item"
      >
        {typeof sheet === "object" && sheet !== null && (
          <ItemForm mealId={meal.id} item={sheet.edit} applyChange={applyChange} onDone={() => setSheet(null)} />
        )}
      </BottomSheet>
      <BottomSheet
        open={sheet === "combo"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Save as combo"
        description="Saves the summed values as one My Foods entry."
      >
        <ComboForm mealId={meal.id} items={optimistic} onDone={() => setSheet(null)} />
      </BottomSheet>
    </div>
  );
}

function MealDetailsForm({ meal, time, date }: { meal: Meal; time: string | null; date: string }) {
  const [type, setType] = useState(meal.type);
  const [t, setT] = useState(time ?? "");
  const [note, setNote] = useState(meal.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const dirty = type !== meal.type || t !== (time ?? "") || note !== (meal.note ?? "");

  async function save() {
    const input = { type, time: normalizeTimeInput(t), note };
    setT(input.time);
    const parsed = updateMealSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setPending(true);
    try {
      const result = await updateMealAction(meal.id, input);
      if (result.ok) {
        setErrors({});
        toast.success("Meal saved");
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="text-base font-semibold">
        Details
      </h2>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field id="meal-type" label="Meal" error={errors.type}>
            <NativeSelect id="meal-type" value={type} onChange={(e) => setType(e.target.value)}>
              {MEAL_TYPES.map((m) => (
                <option key={m} value={m}>
                  {MEAL_TYPE_LABEL[m]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="meal-time" label="Time (24 h)" error={errors.time} hint={`Day of ${date}`}>
            <TextInput
              id="meal-time"
              inputMode="numeric"
              placeholder="13:30"
              autoComplete="off"
              maxLength={5}
              value={t}
              onChange={(e) => setT(e.target.value)}
              onBlur={() => setT((v) => normalizeTimeInput(v))}
              aria-invalid={!!errors.time}
            />
          </Field>
        </div>
        <Field id="meal-note" label="Note (optional)" error={errors.note}>
          <Textarea id="meal-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" className="h-11" disabled={!dirty || pending}>
          Save details
        </Button>
      </form>
    </section>
  );
}

function ComboForm({ mealId, items, onDone }: { mealId: string; items: MealItem[]; onDone: () => void }) {
  const [name, setName] = useState(
    items
      .map((i) => i.name)
      .join(" + ")
      .slice(0, 80),
  );
  const [pending, setPending] = useState(false);
  const totals = sumNutrition(items);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        try {
          const result = await saveComboAction(mealId, name);
          if (result.ok) {
            toast.success(`Saved “${result.data.name}” to My Foods`);
            onDone();
          } else toast.error(result.error);
        } finally {
          setPending(false);
        }
      }}
    >
      <Field id="combo-name" label="Name">
        <TextInput id="combo-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <p className="text-sm text-muted-foreground tabular-nums">
        {fmt(totals.kcal)} kcal · {fmt(totals.protein_g)} g protein
      </p>
      <Button type="submit" className="h-11" disabled={pending || !name.trim()}>
        Save combo
      </Button>
    </form>
  );
}
