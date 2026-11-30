import { Utensils } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

function Progress({
  label,
  value,
  target,
  unit,
}: {
  label: string;
  value: number;
  target: number | null;
  unit: string;
}) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="text-sm tabular-nums">
          <span className="text-lg font-semibold">{Math.round(value)}</span>
          {target ? ` / ${target}` : ""} {unit}
        </span>
      </div>
      {target ? (
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** Meal thumbnails and kcal/protein against targets. Thumbnails arrive with the food slice (FR-FOOD-1–4, FR-FOOD-7). */
export function MealsStrip({ summary, profile }: TodaySectionProps) {
  const kcal = Number(summary?.kcal_in ?? 0);
  const protein = Number(summary?.protein_g ?? 0);
  return (
    <Section title="Food" id="food">
      <div className="flex flex-col gap-3">
        <Progress label="Calories" value={kcal} target={profile.kcal_target} unit="kcal" />
        <Progress label="Protein" value={protein} target={profile.protein_target_g} unit="g" />
        {kcal === 0 && (
          <EmptyState
            icon={Utensils}
            title="No meals yet"
            description="Snap a photo of your first meal with the + button."
            className="py-3"
          />
        )}
      </div>
    </Section>
  );
}
