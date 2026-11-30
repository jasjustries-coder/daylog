"use client";

import { Field, NativeSelect, NumberInput, numberToString, toNumberOrNull } from "@/components/settings/field";

/** Body metric inputs (FR-HAB-1), shared by the Today sheet and the Day view edit mode. Values are raw strings. */
export type MetricsDraft = { weight_kg: string; sleep_hours: string; sleep_quality: string; steps: string };

type MetricsLike = {
  weight_kg: number | null;
  sleep_hours: number | null;
  sleep_quality: number | null;
  steps: number | null;
} | null;

export function toMetricsDraft(m: MetricsLike): MetricsDraft {
  return {
    weight_kg: numberToString(m?.weight_kg),
    sleep_hours: numberToString(m?.sleep_hours),
    sleep_quality: numberToString(m?.sleep_quality),
    steps: numberToString(m?.steps),
  };
}

export function fromMetricsDraft(d: MetricsDraft) {
  return {
    weight_kg: toNumberOrNull(d.weight_kg),
    sleep_hours: toNumberOrNull(d.sleep_hours),
    sleep_quality: toNumberOrNull(d.sleep_quality),
    steps: toNumberOrNull(d.steps.replace(/[\s,]/g, "")),
  };
}

export function MetricsFields({
  draft,
  onChange,
  errors,
  idPrefix,
  errorPrefix = "",
}: {
  draft: MetricsDraft;
  onChange: (draft: MetricsDraft) => void;
  errors: Record<string, string>;
  idPrefix: string;
  errorPrefix?: string;
}) {
  const set = (key: keyof MetricsDraft) => (value: string) => onChange({ ...draft, [key]: value });
  const err = (key: string) => errors[`${errorPrefix}${key}`];
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field id={`${idPrefix}-weight`} label="Weight (kg)" error={err("weight_kg")}>
        <NumberInput
          id={`${idPrefix}-weight`}
          decimal
          placeholder="72.5"
          value={draft.weight_kg}
          onChange={(e) => set("weight_kg")(e.target.value)}
        />
      </Field>
      <Field id={`${idPrefix}-steps`} label="Steps" error={err("steps")}>
        <NumberInput
          id={`${idPrefix}-steps`}
          placeholder="8000"
          value={draft.steps}
          onChange={(e) => set("steps")(e.target.value)}
        />
      </Field>
      <Field id={`${idPrefix}-sleep`} label="Sleep (hours)" error={err("sleep_hours")}>
        <NumberInput
          id={`${idPrefix}-sleep`}
          decimal
          placeholder="7.5"
          value={draft.sleep_hours}
          onChange={(e) => set("sleep_hours")(e.target.value)}
        />
      </Field>
      <Field id={`${idPrefix}-quality`} label="Sleep quality" error={err("sleep_quality")}>
        <NativeSelect
          id={`${idPrefix}-quality`}
          value={draft.sleep_quality}
          onChange={(e) => set("sleep_quality")(e.target.value)}
        >
          <option value="">–</option>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={String(n)}>
              {n} / 5
            </option>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}
