"use client";

import { useState } from "react";
import { toast } from "sonner";
import { saveProfile } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { profileSchema } from "@/lib/schemas/settings";
import type { Profile } from "@/lib/services/profile";
import { Field, NativeSelect, NumberInput, TextInput, numberToString, toNumberOrNull } from "./field";

const WEIGHT_KEYS = [
  { key: "tasks", label: "Tasks" },
  { key: "gym", label: "Gym" },
  { key: "calories", label: "Calories" },
  { key: "habits", label: "Habits" },
] as const;

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function ProfileForm({ profile, timeZones }: { profile: Profile; timeZones: string[] }) {
  const [displayName, setDisplayName] = useState(profile.display_name ?? "");
  const [timezone, setTimezone] = useState(profile.timezone);
  const [dayStart, setDayStart] = useState(profile.day_start_hour);
  const [height, setHeight] = useState(numberToString(profile.height_cm));
  const [weight, setWeight] = useState(numberToString(profile.weight_kg));
  const [kcal, setKcal] = useState(numberToString(profile.kcal_target));
  const [protein, setProtein] = useState(numberToString(profile.protein_target_g));
  const [water, setWater] = useState(numberToString(profile.water_target_ml));
  const [weights, setWeights] = useState({
    tasks: numberToString(profile.score_weights.tasks),
    gym: numberToString(profile.score_weights.gym),
    calories: numberToString(profile.score_weights.calories),
    habits: numberToString(profile.score_weights.habits),
  });
  const [excludeSkipped, setExcludeSkipped] = useState(profile.score_weights.exclude_skipped_with_reason);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const zones = timeZones.includes(timezone) ? timeZones : [timezone, ...timeZones];

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input = {
      display_name: displayName,
      timezone,
      day_start_hour: dayStart,
      height_cm: toNumberOrNull(height),
      weight_kg: toNumberOrNull(weight),
      kcal_target: toNumberOrNull(kcal),
      protein_target_g: toNumberOrNull(protein),
      water_target_ml: toNumberOrNull(water),
      score_weights: {
        tasks: toNumberOrNull(weights.tasks) ?? 0,
        gym: toNumberOrNull(weights.gym) ?? 0,
        calories: toNumberOrNull(weights.calories) ?? 0,
        habits: toNumberOrNull(weights.habits) ?? 0,
        exclude_skipped_with_reason: excludeSkipped,
      },
    };
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])));
      toast.error("Check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      const result = await saveProfile(input);
      if (result.ok) {
        setErrors({});
        toast.success("Profile saved");
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  const weightSum = WEIGHT_KEYS.reduce((sum, { key }) => sum + (toNumberOrNull(weights[key]) || 0), 0);

  return (
    <form onSubmit={onSubmit} className="flex max-w-xl flex-col gap-8">
      <section className="flex flex-col gap-4" aria-labelledby="about">
        <h2 id="about" className="text-base font-semibold">
          About you
        </h2>
        <Field id="display-name" label="Name" error={errors.display_name}>
          <TextInput id="display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="height" label="Height (cm)" error={errors.height_cm}>
            <NumberInput id="height" decimal value={height} onChange={(e) => setHeight(e.target.value)} />
          </Field>
          <Field id="weight" label="Weight (kg)" error={errors.weight_kg}>
            <NumberInput id="weight" decimal value={weight} onChange={(e) => setWeight(e.target.value)} />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="day">
        <h2 id="day" className="text-base font-semibold">
          Your day
        </h2>
        <Field id="timezone" label="Time zone" error={errors.timezone}>
          <NativeSelect id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id="day-start"
          label="Day starts at"
          error={errors.day_start_hour}
          hint="Anything logged before this hour counts for the previous day."
        >
          <NativeSelect id="day-start" value={dayStart} onChange={(e) => setDayStart(Number(e.target.value))}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </NativeSelect>
        </Field>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="targets">
        <h2 id="targets" className="text-base font-semibold">
          Daily targets
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field id="kcal-target" label="Calories (kcal)" error={errors.kcal_target}>
            <NumberInput id="kcal-target" value={kcal} onChange={(e) => setKcal(e.target.value)} />
          </Field>
          <Field id="protein-target" label="Protein (g)" error={errors.protein_target_g}>
            <NumberInput id="protein-target" value={protein} onChange={(e) => setProtein(e.target.value)} />
          </Field>
          <Field id="water-target" label="Water (ml)" error={errors.water_target_ml}>
            <NumberInput id="water-target" value={water} onChange={(e) => setWater(e.target.value)} />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="score">
        <div>
          <h2 id="score" className="text-base font-semibold">
            Day score weights
          </h2>
          <p className="text-sm text-muted-foreground">
            Relative weights; parts with no data that day are left out and the rest scaled to 100. Total now:{" "}
            {weightSum}.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {WEIGHT_KEYS.map(({ key, label }) => (
            <Field key={key} id={`weight-${key}`} label={label} error={errors[`score_weights.${key}`]}>
              <NumberInput
                id={`weight-${key}`}
                value={weights[key]}
                onChange={(e) => setWeights((w) => ({ ...w, [key]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        {errors.score_weights && (
          <p role="alert" className="text-xs text-destructive">
            {errors.score_weights}
          </p>
        )}
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="exclude-skipped" className="leading-snug">
            Don’t count tasks skipped with a reason against the score
          </Label>
          <Switch id="exclude-skipped" checked={excludeSkipped} onCheckedChange={setExcludeSkipped} />
        </div>
      </section>

      <p className="text-sm text-muted-foreground">Units: kg, cm, kcal, 24-hour time.</p>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:p-0">
        <Button type="submit" className="h-11 w-full sm:w-auto sm:px-6" disabled={pending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
