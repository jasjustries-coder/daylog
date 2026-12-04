"use client";

import { useState } from "react";
import { Tag } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  createCategory,
  createSpendCategory,
  deleteCategory,
  deleteSpendCategory,
  restoreCategory,
  restoreSpendCategory,
  updateCategory,
  updateSpendCategory,
} from "@/components/offline/actions";
import { CATEGORY_COLORS, categorySchema } from "@/lib/schemas/settings";
import type { Category } from "@/lib/services/libraries";
import { cn } from "@/lib/utils";
import { Field, TextInput } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

const KINDS = {
  task: {
    actions: { create: createCategory, update: updateCategory, remove: deleteCategory, restore: restoreCategory },
    empty: "Categories group tasks, like Work or Health.",
  },
  spend: {
    actions: {
      create: createSpendCategory,
      update: updateSpendCategory,
      remove: deleteSpendCategory,
      restore: restoreSpendCategory,
    },
    empty: "Spend categories group what you spend, like Food or Travel.",
  },
} as const;

/** Task categories (FR-SET-2) or spend categories (FR-SPEND-2): a name and a colour dot each. */
export function CategoriesEditor({
  items,
  kind = "task",
}: {
  items: Pick<Category, "id" | "name" | "color" | "sort_order">[];
  kind?: keyof typeof KINDS;
}) {
  const nextOrder = items.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1;
  return (
    <LibraryEditor
      items={items}
      noun="Category"
      actions={KINDS[kind].actions}
      renderItem={(c) => (
        <span className="flex min-w-0 items-center gap-3">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: c.color ?? "#64748b" }}
            aria-hidden
          />
          <span className="truncate font-medium">{c.name}</span>
        </span>
      )}
      renderForm={(props) => <CategoryForm {...props} nextOrder={nextOrder} />}
      empty={<EmptyState icon={Tag} title="No categories" description={KINDS[kind].empty} />}
    />
  );
}

type CategoryItem = Pick<Category, "id" | "name" | "color" | "sort_order">;

function CategoryForm({ item, save, onSaved, nextOrder }: FormRenderProps<CategoryItem> & { nextOrder: number }) {
  const [name, setName] = useState(item?.name ?? "");
  const [color, setColor] = useState(item?.color ?? CATEGORY_COLORS[0]!);
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const input = { name, color, sort_order: item?.sort_order ?? nextOrder };
        const parsed = categorySchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="category-name" label="Name" error={errors.name}>
        <TextInput id="category-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Colour</legend>
        <div className="flex flex-wrap gap-1">
          {CATEGORY_COLORS.map((c) => (
            <label key={c} className="flex size-11 cursor-pointer items-center justify-center rounded-full">
              <input
                type="radio"
                name="color"
                value={c}
                checked={color === c}
                onChange={() => setColor(c)}
                className="peer sr-only"
                aria-label={c}
              />
              <span
                className={cn(
                  "size-7 rounded-full ring-offset-2 ring-offset-background peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50",
                  color === c && "ring-2 ring-foreground",
                )}
                style={{ backgroundColor: c }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
