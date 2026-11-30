"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { saveReflection } from "@/app/(app)/_actions/daily";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const PROMPTS = [
  { key: "reflection_well", label: "What went well?", placeholder: "Wins, big or small" },
  { key: "reflection_bad", label: "What didn’t?", placeholder: "What got in the way" },
  { key: "reflection_change", label: "What will I change tomorrow?", placeholder: "One concrete change" },
] as const;

const noSubscribe = () => () => {};

type Values = Record<(typeof PROMPTS)[number]["key"], string>;

/** The three end-of-day prompts (FR-JRNL-1). Save sticks above the keyboard (FR-MOB-5). */
export function ReflectionForm({ dayId, initial }: { dayId: string; initial: Values }) {
  const [values, setValues] = useState<Values>(initial);
  const [pending, setPending] = useState(false);
  // True once hydrated: typing before then would be replaced by the server value.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const dirty = PROMPTS.some((p) => values[p.key] !== initial[p.key]);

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
      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mx-1 bg-card px-1 py-2 sm:bottom-0">
        <Button type="submit" className="h-11 w-full" disabled={pending}>
          Save reflection
        </Button>
        {dirty && <p className="pt-1 text-center text-xs text-muted-foreground">Unsaved changes</p>}
      </div>
    </form>
  );
}
