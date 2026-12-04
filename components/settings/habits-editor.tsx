"use client";

import { useState } from "react";
import { CircleCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createHabit, deleteHabit, restoreHabit, updateHabit } from "@/components/offline/actions";
import { habitSchema } from "@/lib/schemas/settings";
import type { Habit } from "@/lib/services/libraries";
import { Field, TextInput } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

export function HabitsEditor({ items }: { items: Habit[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Habit"
      actions={{ create: createHabit, update: updateHabit, remove: deleteHabit, restore: restoreHabit }}
      renderItem={(h) => (
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{h.name}</span>
            {!h.active && <Badge variant="secondary">Paused</Badge>}
          </span>
          {h.target && <span className="truncate text-sm text-muted-foreground">{h.target}</span>}
        </span>
      )}
      renderForm={(props) => <HabitForm {...props} />}
      empty={
        <EmptyState icon={CircleCheck} title="No habits yet" description="Add one, like “Read 20 min” or “No sugar”." />
      }
    />
  );
}

function HabitForm({ item, save, onSaved }: FormRenderProps<Habit>) {
  const [name, setName] = useState(item?.name ?? "");
  const [target, setTarget] = useState(item?.target ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const input = { name, target, active };
        const parsed = habitSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="habit-name" label="Name" error={errors.name}>
        <TextInput id="habit-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </Field>
      <Field id="habit-target" label="Daily target (optional)" error={errors.target} hint="For example “20 minutes”.">
        <TextInput id="habit-target" value={target} onChange={(e) => setTarget(e.target.value)} maxLength={80} />
      </Field>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="habit-active">Active</Label>
        <Switch id="habit-active" checked={active} onCheckedChange={setActive} />
      </div>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
