"use client";

import { useState } from "react";
import { Gauge } from "lucide-react";
import { createTracker, deleteTracker, restoreTracker, updateTracker } from "@/app/(app)/settings/actions";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { trackerSchema } from "@/lib/schemas/journal";
import type { Tracker } from "@/lib/services/libraries";
import { TRACKER_TYPE_LABEL, TRACKER_TYPES, type TrackerType } from "@/lib/trackers";
import { Field, NativeSelect, TextInput } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

/** Settings → Trackers (FR-HAB-3): custom per-day fields with a type. */
export function TrackersEditor({ items }: { items: Tracker[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Tracker"
      actions={{ create: createTracker, update: updateTracker, remove: deleteTracker, restore: restoreTracker }}
      renderItem={(t) => (
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{t.name}</span>
            {!t.active && <Badge variant="secondary">Paused</Badge>}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {TRACKER_TYPE_LABEL[t.type as TrackerType] ?? t.type}
            {t.unit ? ` · ${t.unit}` : ""}
          </span>
        </span>
      )}
      renderForm={(props) => <TrackerForm {...props} />}
      empty={
        <EmptyState
          icon={Gauge}
          title="No trackers yet"
          description="Add one for anything you want to log daily, like “Caffeine (cups)” or “Meditated”."
        />
      }
    />
  );
}

function TrackerForm({ item, save, onSaved }: FormRenderProps<Tracker>) {
  const [name, setName] = useState(item?.name ?? "");
  const [type, setType] = useState<TrackerType>((item?.type as TrackerType) ?? "number");
  const [unit, setUnit] = useState(item?.unit ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const input = { name, type, unit: type === "number" ? unit : null, active };
        const parsed = trackerSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="tracker-name" label="Name" error={errors.name}>
        <TextInput id="tracker-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </Field>
      <Field
        id="tracker-type"
        label="Type"
        error={errors.type}
        hint={item ? "Changing the type keeps old values only where they still fit." : undefined}
      >
        <NativeSelect id="tracker-type" value={type} onChange={(e) => setType(e.target.value as TrackerType)}>
          {TRACKER_TYPES.map((t) => (
            <option key={t} value={t}>
              {TRACKER_TYPE_LABEL[t]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {type === "number" && (
        <Field id="tracker-unit" label="Unit (optional)" error={errors.unit} hint="For example cups, L, pages.">
          <TextInput id="tracker-unit" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} />
        </Field>
      )}
      <div className="flex min-h-11 items-center justify-between gap-4">
        <Label htmlFor="tracker-active">Active</Label>
        <Switch id="tracker-active" checked={active} onCheckedChange={setActive} />
      </div>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
