"use client";

import { useState } from "react";
import { Apple } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createFood, deleteFood, restoreFood, updateFood } from "@/app/(app)/settings/actions";
import { foodSchema } from "@/lib/schemas/settings";
import type { Food } from "@/lib/services/libraries";
import { Field, NumberInput, TextInput, numberToString, toNumberOrNull } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

export function FoodsEditor({ items }: { items: Food[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Food"
      actions={{ create: createFood, update: updateFood, remove: deleteFood, restore: restoreFood }}
      renderItem={(f) => (
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{f.name}</span>
            {f.is_combo && <Badge variant="secondary">Meal</Badge>}
          </span>
          <span className="truncate text-sm text-muted-foreground tabular-nums">
            {[f.serving_desc, `${Math.round(f.kcal)} kcal`, `${f.protein_g} g protein`].filter(Boolean).join(" · ")}
          </span>
        </span>
      )}
      renderForm={(props) => <FoodForm {...props} />}
      empty={
        <EmptyState
          icon={Apple}
          title="My Foods is empty"
          description="Save foods and whole meals once, then log them with one tap."
        />
      }
    />
  );
}

function FoodForm({ item, save, onSaved }: FormRenderProps<Food>) {
  const [name, setName] = useState(item?.name ?? "");
  const [serving, setServing] = useState(item?.serving_desc ?? "");
  const [kcal, setKcal] = useState(numberToString(item?.kcal));
  const [protein, setProtein] = useState(numberToString(item?.protein_g));
  const [carbs, setCarbs] = useState(numberToString(item?.carbs_g));
  const [fat, setFat] = useState(numberToString(item?.fat_g));
  const [isCombo, setIsCombo] = useState(item?.is_combo ?? false);
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const input = {
          name,
          serving_desc: serving,
          kcal: toNumberOrNull(kcal) ?? undefined,
          protein_g: toNumberOrNull(protein) ?? undefined,
          carbs_g: toNumberOrNull(carbs),
          fat_g: toNumberOrNull(fat),
          is_combo: isCombo,
        };
        const parsed = foodSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="food-name" label="Name" error={errors.name}>
        <TextInput id="food-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </Field>
      <Field
        id="food-serving"
        label="Serving (optional)"
        error={errors.serving_desc}
        hint="For example “1 bowl” or “100 g”."
      >
        <TextInput id="food-serving" value={serving} onChange={(e) => setServing(e.target.value)} maxLength={80} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="food-kcal" label="kcal" error={errors.kcal}>
          <NumberInput id="food-kcal" decimal value={kcal} onChange={(e) => setKcal(e.target.value)} />
        </Field>
        <Field id="food-protein" label="Protein (g)" error={errors.protein_g}>
          <NumberInput id="food-protein" decimal value={protein} onChange={(e) => setProtein(e.target.value)} />
        </Field>
        <Field id="food-carbs" label="Carbs (g, optional)" error={errors.carbs_g}>
          <NumberInput id="food-carbs" decimal value={carbs} onChange={(e) => setCarbs(e.target.value)} />
        </Field>
        <Field id="food-fat" label="Fat (g, optional)" error={errors.fat_g}>
          <NumberInput id="food-fat" decimal value={fat} onChange={(e) => setFat(e.target.value)} />
        </Field>
      </div>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="food-combo">Whole meal (combo)</Label>
        <Switch id="food-combo" checked={isCombo} onCheckedChange={setIsCombo} />
      </div>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
