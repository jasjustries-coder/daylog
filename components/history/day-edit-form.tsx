"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Field, NativeSelect } from "@/components/settings/field";
import { fromMetricsDraft, MetricsFields, toMetricsDraft } from "@/components/today/metrics-fields";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveDayEntry } from "@/components/offline/actions";
import { dayEditSchema } from "@/lib/schemas/day-entry";
import { cn } from "@/lib/utils";

export type DayEditValues = {
  mood: number | null;
  energy: number | null;
  reflection_well: string | null;
  reflection_bad: string | null;
  reflection_change: string | null;
  verdict_worked?: string | null;
  verdict_didnt?: string | null;
  metrics: {
    weight_kg: number | null;
    sleep_hours: number | null;
    sleep_quality: number | null;
    steps: number | null;
  } | null;
};

function Scale({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">–</option>
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={String(n)}>
            {n} / 5
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

/** Edit mode of the Day view for a past date: mood, energy, reflection, verdicts and body metrics. */
export function DayEditForm({ date, initial }: { date: string; initial: DayEditValues }) {
  const router = useRouter();
  const [mood, setMood] = useState(initial.mood ? String(initial.mood) : "");
  const [energy, setEnergy] = useState(initial.energy ? String(initial.energy) : "");
  const [well, setWell] = useState(initial.reflection_well ?? "");
  const [bad, setBad] = useState(initial.reflection_bad ?? "");
  const [change, setChange] = useState(initial.reflection_change ?? "");
  const [worked, setWorked] = useState(initial.verdict_worked ?? "");
  const [didnt, setDidnt] = useState(initial.verdict_didnt ?? "");
  const [metrics, setMetrics] = useState(() => toMetricsDraft(initial.metrics));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input = {
      mood: mood ? Number(mood) : null,
      energy: energy ? Number(energy) : null,
      reflection_well: well,
      reflection_bad: bad,
      reflection_change: change,
      verdict_worked: worked,
      verdict_didnt: didnt,
      metrics: fromMetricsDraft(metrics),
    };
    const parsed = dayEditSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])));
      return;
    }
    setPending(true);
    try {
      const result = await saveDayEntry(date, input);
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
        return;
      }
      toast.success("Day saved");
      router.replace(`/day/${date}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex max-w-2xl flex-col gap-6" onSubmit={submit} noValidate aria-label="Edit day">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-medium">Mood & energy</legend>
        <div className="grid grid-cols-2 gap-3">
          <Scale id="edit-mood" label="Mood" value={mood} onChange={setMood} error={errors.mood} />
          <Scale id="edit-energy" label="Energy" value={energy} onChange={setEnergy} error={errors.energy} />
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-medium">Body</legend>
        <MetricsFields
          draft={metrics}
          onChange={setMetrics}
          errors={errors}
          idPrefix="edit-metrics"
          errorPrefix="metrics."
        />
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-medium">Reflection</legend>
        <Field id="edit-well" label="What went well" error={errors.reflection_well}>
          <Textarea
            id="edit-well"
            className="min-h-20 text-base"
            value={well}
            onChange={(e) => setWell(e.target.value)}
          />
        </Field>
        <Field id="edit-bad" label="What didn't" error={errors.reflection_bad}>
          <Textarea id="edit-bad" className="min-h-20 text-base" value={bad} onChange={(e) => setBad(e.target.value)} />
        </Field>
        <Field id="edit-change" label="What to change" error={errors.reflection_change}>
          <Textarea
            id="edit-change"
            className="min-h-20 text-base"
            value={change}
            onChange={(e) => setChange(e.target.value)}
          />
        </Field>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-medium">Verdict</legend>
        <Field id="edit-worked" label="What worked" error={errors.verdict_worked}>
          <Textarea
            id="edit-worked"
            className="min-h-16 text-base"
            value={worked}
            onChange={(e) => setWorked(e.target.value)}
          />
        </Field>
        <Field id="edit-didnt" label="What didn't work" error={errors.verdict_didnt}>
          <Textarea
            id="edit-didnt"
            className="min-h-16 text-base"
            value={didnt}
            onChange={(e) => setDidnt(e.target.value)}
          />
        </Field>
      </fieldset>
      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] flex gap-2 bg-background/95 py-2 backdrop-blur sm:bottom-0">
        <Button type="submit" className="h-11 flex-1 px-6 sm:flex-none" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Link href={`/day/${date}`} className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
