"use client";

import { startTransition, useMemo, useOptimistic, useState } from "react";
import { toast } from "sonner";
import { setTrackerValue } from "@/components/offline/actions";
import { usePendingOps } from "@/components/offline/sync";
import { NumberInput, TextInput } from "@/components/settings/field";
import { overlayTrackers } from "@/lib/offline-overlay";
import type { TrackerValue, TrackerWithValue } from "@/lib/services/trackers";
import { cn } from "@/lib/utils";

type Change = { id: string; value: TrackerValue };

/**
 * Today's tracker values (FR-HAB-3). Taps (yes/no, 1–5) save at once; numbers and text save on Enter or when
 * the field loses focus. Values show instantly and roll back with a toast if the save fails.
 */
export function TrackerFields({ dayId, trackers }: { dayId: string; trackers: TrackerWithValue[] }) {
  const ops = usePendingOps();
  const shown = useMemo(() => overlayTrackers(trackers, ops, dayId), [trackers, ops, dayId]);
  const [optimistic, apply] = useOptimistic(shown, (state: TrackerWithValue[], change: Change) =>
    state.map((t) => (t.id === change.id ? { ...t, value: change.value } : t)),
  );

  function save(tracker: TrackerWithValue, value: TrackerValue) {
    startTransition(async () => {
      apply({ id: tracker.id, value });
      const result = await setTrackerValue({ trackerId: tracker.id, dayId, value });
      if (!result.ok) toast.error(`${tracker.name}: ${result.error}`);
    });
  }

  return (
    <ul className="flex flex-col gap-3">
      {optimistic.map((t) => (
        <li key={t.id} data-tracker={t.name} className="flex flex-col gap-1.5">
          {t.type === "yes_no" || t.type === "scale_1_5" ? (
            <TapField tracker={t} onSave={(v) => save(t, v)} />
          ) : (
            <TypedField key={String(t.value)} tracker={t} onSave={(v) => save(t, v)} />
          )}
        </li>
      ))}
    </ul>
  );
}

function TapField({ tracker, onSave }: { tracker: TrackerWithValue; onSave: (v: TrackerValue) => void }) {
  const options: { value: boolean | number; label: string; aria: string }[] =
    tracker.type === "yes_no"
      ? [
          { value: true, label: "Yes", aria: `${tracker.name}: yes` },
          { value: false, label: "No", aria: `${tracker.name}: no` },
        ]
      : [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n), aria: `${tracker.name} ${n} of 5` }));
  return (
    <>
      <span className="text-sm font-medium" id={`tracker-${tracker.id}-label`}>
        {tracker.name}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`tracker-${tracker.id}-label`}
        className={cn("grid gap-1", tracker.type === "yes_no" ? "grid-cols-2" : "grid-cols-5")}
      >
        {options.map((o) => {
          const selected = tracker.value === o.value;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={o.aria}
              // Tapping the selected value again clears it.
              onClick={() => onSave(selected ? null : o.value)}
              className={cn(
                "h-11 rounded-lg border text-base font-medium tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                selected ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

function TypedField({ tracker, onSave }: { tracker: TrackerWithValue; onSave: (v: TrackerValue) => void }) {
  const initial = tracker.value === null ? "" : String(tracker.value);
  const [draft, setDraft] = useState(initial);
  const id = `tracker-${tracker.id}`;
  const suffix = tracker.type === "duration" ? "min" : tracker.type === "number" ? tracker.unit : null;

  function commit() {
    if (draft.trim() === initial.trim()) return;
    if (draft.trim() === "") return onSave(null);
    if (tracker.type === "text") return onSave(draft.trim());
    const n = Number(draft.trim().replace(",", "."));
    if (!Number.isFinite(n)) {
      toast.error(`${tracker.name}: enter a number`);
      setDraft(initial);
      return;
    }
    onSave(n);
  }

  const common = {
    id,
    value: draft,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
    enterKeyHint: "done" as const,
  };

  return (
    <>
      <label htmlFor={id} className="text-sm font-medium">
        {tracker.name}
      </label>
      <div className="flex items-center gap-2">
        {tracker.type === "text" ? (
          <TextInput {...common} maxLength={500} placeholder="Type and press Enter" />
        ) : (
          <NumberInput
            {...common}
            decimal={tracker.type === "number"}
            placeholder={tracker.type === "duration" ? "Minutes" : "0"}
            className="max-w-40"
          />
        )}
        {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
      </div>
    </>
  );
}
