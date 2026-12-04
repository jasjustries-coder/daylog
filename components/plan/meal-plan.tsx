"use client";

import { startTransition, useOptimistic, useState } from "react";
import { Plus, Trash2, Utensils } from "lucide-react";
import { toast } from "sonner";
import { addPlannedMealItem, removePlannedMealItem, restorePlannedMealItem } from "@/components/offline/actions";
import { EmptyState } from "@/components/empty-state";
import { FormSheet } from "@/components/today/form-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MEAL_TYPE_LABEL, MEAL_TYPES, type MealType } from "@/lib/meals";
import { plannedMealTotals } from "@/lib/planning";
import type { PlannedMeal, PlannedMealItem } from "@/lib/services/planning";
import { cn } from "@/lib/utils";

export type FoodOption = { id: string; name: string; kcal: number; protein_g: number; serving_desc: string | null };

type Change =
  | { type: "add"; mealType: MealType; item: PlannedMealItem }
  | { type: "remove"; id: string }
  | { type: "restore"; mealType: MealType; item: PlannedMealItem };

const TYPE_ORDER: MealType[] = ["breakfast", "lunch", "snack", "dinner", "drink"];

function applyChange(state: PlannedMeal[], change: Change): PlannedMeal[] {
  if (change.type === "remove") {
    return state.map((m) => ({ ...m, items: m.items.filter((i) => i.id !== change.id) })).filter((m) => m.items.length);
  }
  const existing = state.find((m) => m.type === change.mealType);
  if (existing) return state.map((m) => (m === existing ? { ...m, items: [...m.items, change.item] } : m));
  return [...state, { id: `pending-${change.mealType}`, type: change.mealType, items: [change.item] }].sort(
    (a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
  );
}

function Total({ label, value, target, unit }: { label: string; value: number; target: number | null; unit: string }) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        <span className="text-xl font-semibold" data-testid={`planned-${label.toLowerCase()}`}>
          {Math.round(value)}
        </span>
        <span className="text-sm text-muted-foreground">
          {target ? ` / ${target}` : ""} {unit}
        </span>
      </span>
      {target ? (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label={`Planned ${label.toLowerCase()} against target`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** Plan meals from My Foods (FR-PLAN-4) with planned kcal and protein against targets. Not counted as eaten. */
export function MealPlan({
  dayId,
  meals,
  foods,
  targets,
}: {
  dayId: string;
  meals: PlannedMeal[];
  foods: FoodOption[];
  targets: { kcal: number | null; protein: number | null };
}) {
  const [optimistic, apply] = useOptimistic(meals, applyChange);
  const [open, setOpen] = useState(false);
  const [mealType, setMealType] = useState<MealType>("breakfast");
  const [query, setQuery] = useState("");
  const totals = plannedMealTotals(
    optimistic.flatMap((m) => m.items),
    targets,
  );
  const q = query.trim().toLowerCase();
  const matches = (q ? foods.filter((f) => f.name.toLowerCase().includes(q)) : foods).slice(0, 30);

  function add(food: FoodOption) {
    const type = mealType;
    startTransition(async () => {
      apply({
        type: "add",
        mealType: type,
        item: { id: `pending-${food.id}-${Date.now()}`, name: food.name, kcal: food.kcal, protein_g: food.protein_g },
      });
      const result = await addPlannedMealItem({ day_id: dayId, type, food_id: food.id });
      if (!result.ok) toast.error(result.error);
      else toast.success(`${food.name} added to ${MEAL_TYPE_LABEL[type].toLowerCase()}`);
    });
  }

  function remove(mealType: MealType, item: PlannedMealItem) {
    startTransition(async () => {
      apply({ type: "remove", id: item.id });
      const result = await removePlannedMealItem(item.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast(`${item.name} removed`, {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              apply({ type: "restore", mealType, item });
              const restored = await restorePlannedMealItem(item.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        <Total label="Calories" value={totals.kcal} target={targets.kcal} unit="kcal" />
        <Total label="Protein" value={totals.protein_g} target={targets.protein} unit="g" />
      </div>
      {optimistic.length === 0 ? (
        <EmptyState
          icon={Utensils}
          title="No meals planned"
          description="Pick foods you already eat from My Foods to see the day’s calories and protein ahead of time."
          className="py-2"
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Planned meals">
          {optimistic.map((m) => (
            <li key={m.type} className="flex flex-col gap-1">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {MEAL_TYPE_LABEL[m.type]}
              </p>
              <ul className="flex flex-col gap-1" aria-label={`Planned ${MEAL_TYPE_LABEL[m.type].toLowerCase()}`}>
                {m.items.map((i) => (
                  <li
                    key={i.id}
                    className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg pl-2 ring-1 ring-foreground/10"
                  >
                    <span className="min-w-0 flex-1 truncate">{i.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {Math.round(i.kcal)} kcal · {Math.round(i.protein_g)} g
                    </span>
                    <Button
                      variant="ghost"
                      className="size-11 text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${i.name}`}
                      onClick={() => remove(m.type, i)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Planned meals are not counted as eaten.</p>
      <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> Plan a meal
      </Button>

      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title="Plan a meal"
        description="Tap foods to add one serving each."
      >
        <div className="grid grid-cols-3 gap-1 min-[400px]:grid-cols-5" role="radiogroup" aria-label="Meal">
          {MEAL_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={mealType === t}
              onClick={() => setMealType(t)}
              className={cn(
                "h-11 min-w-0 truncate rounded-lg border px-1 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                mealType === t ? "border-primary bg-primary text-primary-foreground" : "border-input",
              )}
            >
              {MEAL_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        {foods.length === 0 ? (
          <EmptyState
            icon={Utensils}
            title="My Foods is empty"
            description="Save foods you eat often, then plan meals from them."
            action={{ href: "/settings/foods", label: "Open My Foods" }}
            className="py-2"
          />
        ) : (
          <div className="flex flex-col gap-2">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search My Foods"
              aria-label="Search My Foods"
              className="h-11 text-base"
              enterKeyHint="search"
            />
            <ul className="flex flex-col gap-1" aria-label="My Foods">
              {matches.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => add(f)}
                    aria-label={`Add ${f.name}`}
                    className="flex min-h-12 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left ring-1 ring-foreground/10 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{f.name}</span>
                      {f.serving_desc && (
                        <span className="truncate text-xs text-muted-foreground">{f.serving_desc}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {Math.round(f.kcal)} kcal · {Math.round(f.protein_g)} g
                    </span>
                    <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
              {matches.length === 0 && <li className="py-2 text-sm text-muted-foreground">No foods match.</li>}
            </ul>
          </div>
        )}
      </FormSheet>
    </div>
  );
}
