"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { saveReflection } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const PROMPTS = [
  { key: "reflection_well", label: "What went well?", placeholder: "Wins, big or small" },
  { key: "reflection_bad", label: "What didn’t?", placeholder: "What got in the way" },
  { key: "reflection_change", label: "What will I change tomorrow?", placeholder: "One concrete change" },
] as const;

/** Verdicts (FR-JRNL-5): short calls on what made the day work, read later next to the Insights. */
const VERDICTS = [
  { key: "verdict_worked", label: "What worked", placeholder: "e.g. planning the night before, gym at 7" },
  { key: "verdict_didnt", label: "What didn’t", placeholder: "e.g. late coffee, meetings after 18:00" },
] as const;

const FIELDS = [...PROMPTS, ...VERDICTS];

const noSubscribe = () => () => {};

type Values = Record<(typeof FIELDS)[number]["key"], string>;

/** The three end-of-day prompts (FR-JRNL-1) and the two verdicts (FR-JRNL-5). Markdown works in every field. */
export function ReflectionForm({ dayId, initial }: { dayId: string; initial: Values }) {
  const [values, setValues] = useState<Values>(initial);
  const [pending, setPending] = useState(false);
  // True once hydrated: typing before then would be replaced by the server value.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const dirty = FIELDS.some((p) => values[p.key] !== initial[p.key]);

  async function save() {
    setPending(true);
    try {
      const result = await saveReflection(dayId, values);
      if (result.ok) toast.success("Reflection saved");
      else toast.error(result.error);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      data-hydrated={hydrated}
      aria-label="Reflection"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {PROMPTS.map((p) => (
        <div key={p.key} className="flex flex-col gap-1.5">
          <Label htmlFor={`reflect-${p.key}`}>{p.label}</Label>
          <Textarea
            id={`reflect-${p.key}`}
            value={values[p.key]}
            onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))}
            rows={3}
            maxLength={4000}
            placeholder={p.placeholder}
          />
        </div>
      ))}
      <fieldset className="flex flex-col gap-4 rounded-xl border p-3">
        <legend className="px-1 text-sm font-medium">Verdict</legend>
        {VERDICTS.map((p) => (
          <div key={p.key} className="flex flex-col gap-1.5">
            <Label htmlFor={`reflect-${p.key}`}>{p.label}</Label>
            <Textarea
              id={`reflect-${p.key}`}
              value={values[p.key]}
              onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))}
              rows={2}
              maxLength={4000}
              placeholder={p.placeholder}
            />
          </div>
        ))}
      </fieldset>
      <div className="pt-1">
        <Button type="submit" className="h-11 w-full" disabled={pending}>
          Save reflection
        </Button>
        {dirty && <p className="pt-1 text-center text-xs text-muted-foreground">Unsaved changes</p>}
      </div>
    </form>
  );
}
