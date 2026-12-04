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
import { getWorkoutRecords } from "@/lib/services/records";
import { getTemplatePlan, listTemplates } from "@/lib/services/templates";
import { getBodyWeightKg, getWorkout, toSetValues } from "@/lib/services/workouts";
import { templateOption } from "@/lib/templates";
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
  const ctx = await getUserContext();
  if (id === "new") {
    const templates = await listTemplates(ctx);
    return (
      <>
        <PageHeader title="Start workout" description="Pick a template or a type; the clock starts now." />
        <WorkoutTypePicker templates={templates.map(templateOption)} />
      </>
    );
  }

  const detail = await getWorkout(ctx, id);
  if (!detail) notFound();
  const { workout, sets } = detail;
  const loggedIds = [...new Set(sets.map((s) => s.exercise_id))];
  const [library, profile, weight, plan, logged] = await Promise.all([
    exercises.list(ctx),
    getProfile(ctx),
    getBodyWeightKg(ctx),
    getTemplatePlan(ctx, workout),
    getWorkoutRecords(ctx, loggedIds),
  ]);
  // Records of template exercises not logged yet in this workout.
  const plannedIds = (plan?.items ?? []).map((i) => i.exercise.id).filter((id) => !loggedIds.includes(id));
  const planned = plannedIds.length > 0 ? await getWorkoutRecords(ctx, plannedIds) : null;
  const prsBySet = logged.prsBySet;
  const records = { ...logged.records, ...planned?.records };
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
        plan={plan}
        prsBySet={prsBySet}
        records={records}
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
