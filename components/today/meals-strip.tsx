import Link from "next/link";
import { Camera, Utensils } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { AddMealButtons } from "@/components/food/add-meal-buttons";
import { PendingMeals } from "@/components/food/pending-meals";
import { PlannedMealsToday } from "@/components/plan/planned-today";
import { WaterRow } from "@/components/food/water-row";
import { MEAL_TYPE_LABEL } from "@/lib/meals";
import { getUserContext } from "@/lib/services/context";
import { listMealsForDay } from "@/lib/services/meals";
import { getDayMetrics } from "@/lib/services/metrics";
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
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        <span className="text-2xl font-semibold" data-testid={`food-${label.toLowerCase()}`}>
          {Math.round(value)}
        </span>
        <span className="text-sm text-muted-foreground">
          {target ? ` / ${target}` : ""} {unit}
        </span>
      </span>
      {target ? (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label={`${label} against target`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** Today's meals with thumbnails, kcal / protein against targets, burned and net, and water (FR-FOOD-1/6/7). */
export async function MealsStrip({ day, summary, profile }: TodaySectionProps) {
  const ctx = await getUserContext();
  const [meals, metrics] = await Promise.all([
    listMealsForDay(ctx, day.id, profile.timezone),
    getDayMetrics(ctx, day.id),
  ]);
  const kcalIn = Number(summary?.kcal_in ?? 0);
  const protein = Number(summary?.protein_g ?? 0);
  const burned = Number(summary?.kcal_burned ?? 0);
  const net = Number(summary?.net_kcal ?? kcalIn - burned);

  return (
    <Section title="Food" id="food">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Progress label="Calories" value={kcalIn} target={profile.kcal_target} unit="kcal" />
          <Progress label="Protein" value={protein} target={profile.protein_target_g} unit="g" />
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div className="min-w-0">
            <dt className="text-muted-foreground">Burned (estimate)</dt>
            <dd className="text-lg font-semibold tabular-nums">{burned > 0 ? `~${burned}` : "0"} kcal</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted-foreground">Net</dt>
            <dd className="text-lg font-semibold tabular-nums" data-testid="food-net">
              {Math.round(net)} kcal
            </dd>
          </div>
        </dl>
        <PlannedMealsToday dayId={day.id} />
        <WaterRow
          dayId={day.id}
          ml={metrics?.water_ml ?? 0}
          targetMl={profile.water_target_ml}
          date={day.date}
          settings={{ timezone: profile.timezone, day_start_hour: profile.day_start_hour }}
        />
        <PendingMeals
          date={day.date}
          settings={{ timezone: profile.timezone, day_start_hour: profile.day_start_hour }}
        />

        {meals.length === 0 ? (
          <EmptyState
            icon={Utensils}
            title="No meals yet"
            description="Snap a photo of your meal, then add what was on the plate."
            className="py-3"
          />
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Meals today">
            {meals.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/meal/${m.id}`}
                  className="flex min-h-14 items-center gap-3 rounded-xl p-1 pr-2 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {m.thumbUrl ? (
                    // Signed URLs from the private bucket; next/image would proxy and cache them.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.thumbUrl}
                      alt={`${MEAL_TYPE_LABEL[m.type]} photo`}
                      className="size-12 shrink-0 rounded-lg object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      {m.itemCount === 0 ? (
                        <Camera className="size-5" aria-hidden />
                      ) : (
                        <Utensils className="size-5" aria-hidden />
                      )}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{MEAL_TYPE_LABEL[m.type]}</span>
                    <span className="truncate text-sm text-muted-foreground tabular-nums">
                      {[m.time, m.itemCount === 0 ? "No items yet" : `${Math.round(m.protein_g)} g protein`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="text-lg font-semibold" data-testid="meal-row-kcal">
                      {Math.round(m.kcal)}
                    </span>
                    <span className="text-sm text-muted-foreground"> kcal</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <AddMealButtons />
      </div>
    </Section>
  );
}
