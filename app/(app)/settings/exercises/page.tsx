import type { Metadata } from "next";
import { Suspense } from "react";
import { Trophy } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExercisesEditor } from "@/components/settings/exercises-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { exercises } from "@/lib/services/libraries";
import { listExerciseRecords } from "@/lib/services/records";
import { formatNumber } from "@/lib/workouts";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Exercises" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Exercises" description="MET values drive the kcal estimate for workouts." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-24 rounded-xl" />}>
        <Records />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await exercises.list(ctx);
  return <ExercisesEditor items={items} />;
}

/** FR-GYM-7: current personal records per exercise (heaviest weight and best estimated 1RM, Epley). */
async function Records() {
  const ctx = await getUserContext();
  const records = await listExerciseRecords(ctx);
  return (
    <section aria-labelledby="records-title" className="flex flex-col gap-3 lg:max-w-2xl">
      <div>
        <h2 id="records-title" className="text-base font-semibold">
          Personal records
        </h2>
        <p className="text-sm text-muted-foreground">
          Heaviest weight and best estimated 1RM (weight × (1 + reps ÷ 30)), found automatically from your sets.
        </p>
      </div>
      {records.length === 0 ? (
        <p className="text-sm text-muted-foreground">Log a strength set with a weight to see your records here.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          {records.map((r) => (
            <li key={r.exercise_id} className="flex min-w-0 items-start gap-3 px-4 py-3" aria-label={r.exercise_name}>
              <Trophy className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{r.exercise_name}</span>
                {r.weight && (
                  <span className="text-sm text-muted-foreground tabular-nums" data-testid="record-weight">
                    Heaviest {formatNumber(r.weight.value)} kg × {r.weight.reps} · {r.weight.date}
                  </span>
                )}
                {r.e1rm && (
                  <span className="text-sm text-muted-foreground tabular-nums" data-testid="record-e1rm">
                    e1RM {formatNumber(r.e1rm.value)} kg ({r.e1rm.reps} × {formatNumber(r.e1rm.weight_kg)} kg) ·{" "}
                    {r.e1rm.date}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
