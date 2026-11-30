"use client";

import { Minus, Plus } from "lucide-react";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/settings/field";
import { Button } from "@/components/ui/button";
import { formatNumber, parseNumberInput, stepValue, type SetDraft, type SetKind } from "@/lib/workouts";

/** Reps step 1, weight step 2.5 kg (FR-GYM-3). */
const REP_STEP = 1;
const WEIGHT_STEP = 2.5;

function Stepper({
  id,
  label,
  value,
  step,
  decimal,
  lessLabel,
  moreLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  step: number;
  decimal?: boolean;
  lessLabel: string;
  moreLabel: string;
  onChange: (value: string) => void;
}) {
  const bump = (delta: number) => {
    const n = parseNumberInput(value);
    onChange(formatNumber(stepValue(n != null && Number.isFinite(n) ? n : 0, delta)));
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 items-center gap-1">
        <Button
          type="button"
          variant="outline"
          className="size-11 shrink-0"
          aria-label={lessLabel}
          onClick={() => bump(-step)}
        >
          <Minus aria-hidden />
        </Button>
        <NumberInput
          id={id}
          decimal={decimal}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-w-0 px-1 text-center"
        />
        <Button
          type="button"
          variant="outline"
          className="size-11 shrink-0"
          aria-label={moreLabel}
          onClick={() => bump(step)}
        >
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function SmallField({
  id,
  label,
  value,
  decimal,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  decimal?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NumberInput
        id={id}
        decimal={decimal}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0"
      />
    </div>
  );
}

/** Inputs of one set: steppers for strength, min:sec / km / heart rate for cardio. */
export function SetFields({
  idPrefix,
  kind,
  draft,
  onChange,
}: {
  idPrefix: string;
  kind: SetKind;
  draft: SetDraft;
  onChange: (draft: SetDraft) => void;
}) {
  const set = (key: keyof SetDraft) => (value: string) => onChange({ ...draft, [key]: value });
  if (kind === "strength") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <Stepper
          id={`${idPrefix}-reps`}
          label="Reps"
          value={draft.reps}
          step={REP_STEP}
          lessLabel="Fewer reps"
          moreLabel="More reps"
          onChange={set("reps")}
        />
        <Stepper
          id={`${idPrefix}-weight`}
          label="Weight (kg)"
          value={draft.weight}
          step={WEIGHT_STEP}
          decimal
          lessLabel="Less weight"
          moreLabel="More weight"
          onChange={set("weight")}
        />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-4 gap-2">
      <SmallField id={`${idPrefix}-min`} label="Min" value={draft.min} onChange={set("min")} />
      <SmallField id={`${idPrefix}-sec`} label="Sec" value={draft.sec} placeholder="00" onChange={set("sec")} />
      <SmallField id={`${idPrefix}-km`} label="Km" value={draft.km} decimal onChange={set("km")} />
      <SmallField id={`${idPrefix}-hr`} label="Avg HR" value={draft.hr} placeholder="bpm" onChange={set("hr")} />
    </div>
  );
}

/** Optional per-set RPE (strength). */
export function RpeField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return <SmallField id={id} label="RPE (optional)" value={value} decimal placeholder="1–10" onChange={onChange} />;
}
