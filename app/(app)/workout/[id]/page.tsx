import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { WorkoutLogger, type UiSet } from "@/components/gym/workout-logger";
import { WorkoutTypePicker } from "@/components/gym/workout-type-picker";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { WorkoutType } from "@/lib/calories";
import { getUserContext } from "@/lib/services/context";
import { exercises } from "@/lib/services/libraries";
import { getProfile } from "@/lib/services/profile";
import { getBodyWeightKg, getWorkout, toSetValues } from "@/lib/services/workouts";
import { WORKOUT_TYPE_LABEL } from "@/lib/workouts";

export const metadata: Metadata = { title: "Workout" };

export default function WorkoutPage({ params }: PageProps<"/workout/[id]">) {
  return (
    <>
      <Link
        href="/"
        className="-mb-2 inline-flex h-11 items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden /> Today
      </Link>
      <Suspense fallback={<WorkoutSkeleton />}>
        <WorkoutView params={params} />
      </Suspense>
    </>
  );
}

async function WorkoutView({ params }: { params: PageProps<"/workout/[id]">["params"] }) {
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title="Start workout" description="Pick a type; the clock starts now." />
        <WorkoutTypePicker />
      </>
    );
  }

  const ctx = await getUserContext();
  const detail = await getWorkout(ctx, id);
  if (!detail) notFound();
  const [library, profile, weight] = await Promise.all([exercises.list(ctx), getProfile(ctx), getBodyWeightKg(ctx)]);
  const { workout, sets } = detail;
  const tz = profile.timezone;
  const time = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
          new Date(iso),
        )
      : null;
  const start = time(workout.started_at);
  const end = time(workout.ended_at);
  const uiSets: UiSet[] = sets.map((s) => ({
    ...toSetValues(s),
    id: s.id,
    exercise_id: s.exercise_id,
    set_no: s.set_no,
    exercise: { ...s.exercise, met: Number(s.exercise.met) },
  }));

  return (
    <>
      <PageHeader
        title={`${WORKOUT_TYPE_LABEL[workout.type as WorkoutType] ?? workout.type} workout`}
        description={start ? (end ? `${start}–${end}` : `Started ${start}`) : undefined}
        actions={workout.ended_at ? <Badge variant="secondary">Finished</Badge> : <Badge>In progress</Badge>}
      />
      <WorkoutLogger
        key={workout.id}
        workout={workout}
        sets={uiSets}
        library={library.map((x) => ({
          id: x.id,
          name: x.name,
          type: x.type,
          muscle_group: x.muscle_group,
          met: Number(x.met),
        }))}
        timeZone={tz}
        hasWeight={weight != null}
      />
    </>
  );
}

function WorkoutSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading workout">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-48 rounded-xl" />
      <Skeleton className="h-11 rounded-lg" />
    </div>
  );
}
