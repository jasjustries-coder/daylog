import Link from "next/link";
import {
  ArrowRightLeft,
  Check,
  Circle,
  CircleSlash,
  Clock,
  Dumbbell,
  IndianRupee,
  ListTodo,
  NotebookPen,
  Utensils,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { DayPhotos } from "@/components/photos/day-photos";
import { PlanVsActualSummary } from "@/components/plan/plan-vs-actual";
import { Markdown } from "@/components/markdown";
import { TagList } from "@/components/tags/tag-input";
import { MetricsSummary } from "@/components/today/metrics-summary";
import { Section } from "@/components/today/section";
import { Badge } from "@/components/ui/badge";
import { formatHabitProgress } from "@/lib/habits";
import { formatDuration, formatMinutes } from "@/lib/history";
import { formatRupees } from "@/lib/spend";
import { formatTrackerValue } from "@/lib/trackers";
import type { DayDetail, DayMeal, DayTask, DayWorkout } from "@/lib/services/history";
import { cn } from "@/lib/utils";

/** Read-only Day view sections (FR-HIST-2). */
export function DayViewSections({ detail }: { detail: DayDetail }) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="flex flex-col gap-4">
        <TasksSection tasks={detail.tasks} />
        <TimeSection detail={detail} />
      </div>
      <div className="flex flex-col gap-4">
        <WorkoutSection
          workouts={detail.workouts}
          gymStatus={detail.day.gym_status}
          gymSkipReason={detail.day.gym_skip_reason}
          timezone={detail.timezone}
        />
        <MealsSection meals={detail.meals} />
        <Section title="Day photos" id="day-photos">
          <DayPhotos
            dayId={detail.day.id}
            userId={detail.day.user_id}
            date={detail.date}
            photos={detail.dayPhotos}
            isToday={detail.isToday}
          />
        </Section>
        <SpendSection detail={detail} />
      </div>
      <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1">
        <Section title="Body" id="day-metrics">
          <MetricsSummary metrics={detail.metrics} />
        </Section>
        <MoodHabitsSection detail={detail} />
        <TrackersSection detail={detail} />
        <ReflectionSection detail={detail} />
      </div>
    </div>
  );
}

const TASK_STATUS = {
  done: { icon: Check, label: "Done", className: "text-primary" },
  skipped: { icon: CircleSlash, label: "Skipped", className: "text-muted-foreground" },
  doing: { icon: Clock, label: "In progress", className: "text-foreground" },
  todo: { icon: Circle, label: "Not done", className: "text-muted-foreground" },
} as const;

function TaskRow({ task }: { task: DayTask }) {
  const s = TASK_STATUS[task.status as keyof typeof TASK_STATUS] ?? TASK_STATUS.todo;
  const Icon = s.icon;
  return (
    <li className="flex min-w-0 items-start gap-3 py-2" data-task-status={task.status}>
      <Icon className={cn("mt-0.5 size-5 shrink-0", s.className)} aria-label={s.label} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn("break-words", task.status === "skipped" && "text-muted-foreground line-through")}>
          {task.title}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {task.category && (
            <Badge variant="outline">
              {task.category.color && (
                <span className="size-2 rounded-full" style={{ backgroundColor: task.category.color }} aria-hidden />
              )}
              {task.category.name}
            </Badge>
          )}
          {task.isUnplanned && <Badge variant="secondary">Unplanned</Badge>}
          {task.carried && (
            <Badge variant="secondary">
              <ArrowRightLeft aria-hidden />
              Carried{task.carryCount > 1 ? ` ×${task.carryCount}` : ""}
            </Badge>
          )}
        </span>
        <TagList tags={task.tags} />
        {task.status === "skipped" && (
          <span className="text-sm text-muted-foreground">
            {task.skipReason ? `Reason: ${task.skipReason}` : "No reason given"}
          </span>
        )}
        <PlanVsActualSummary value={task.planVsActual} className="max-w-xs" />
      </div>
    </li>
  );
}

function TasksSection({ tasks }: { tasks: DayTask[] }) {
  const planned = tasks.filter((t) => !t.isUnplanned);
  const unplanned = tasks.filter((t) => t.isUnplanned);
  const done = tasks.filter((t) => t.status === "done").length;
  return (
    <Section
      title="Plan vs actual"
      id="day-tasks"
      action={
        tasks.length > 0 ? (
          <span className="text-sm text-muted-foreground tabular-nums">
            {done} of {tasks.length} done
          </span>
        ) : undefined
      }
    >
      {tasks.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title="No tasks"
          description="Nothing was planned or logged for this day."
          className="py-3"
        />
      ) : (
        <div className="flex flex-col gap-2">
          {planned.length > 0 && (
            <div>
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Planned</h3>
              <ul className="divide-y">
                {planned.map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
              </ul>
            </div>
          )}
          {unplanned.length > 0 && (
            <div>
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Unplanned</h3>
              <ul className="divide-y">
                {unplanned.map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function TimeSection({ detail }: { detail: DayDetail }) {
  const max = Math.max(1, ...detail.minutesByCategory.map((c) => c.minutes));
  return (
    <Section
      title="Time worked"
      id="day-time"
      action={<span className="text-lg font-semibold tabular-nums">{formatMinutes(detail.minutesTotal)}</span>}
    >
      {detail.minutesByCategory.length === 0 ? (
        <p className="text-sm text-muted-foreground">No timed work on this day.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {detail.minutesByCategory.map((c) => (
            <li key={c.name} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 tabular-nums">{formatMinutes(c.minutes)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.round((c.minutes / max) * 100)}%`, backgroundColor: c.color ?? undefined }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function clock(iso: string | null, timezone: string) {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  }).format(new Date(iso));
}

const GYM_LABEL = { went: "Went to the gym", skipped: "Skipped the gym", rest_day: "Rest day" } as const;

function WorkoutCard({ workout, timezone }: { workout: DayWorkout; timezone: string }) {
  const start = clock(workout.startedAt, timezone);
  const end = clock(workout.endedAt, timezone);
  // Group sets by exercise, keeping first-seen order.
  const groups = new Map<string, DayWorkout["sets"]>();
  for (const s of workout.sets) groups.set(s.exercise, [...(groups.get(s.exercise) ?? []), s]);
  return (
    <article className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium capitalize">
          {workout.type}
          {workout.isPlanned && (
            <Badge variant="outline" className="ml-2">
              Planned
            </Badge>
          )}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {start && `${start}${end ? `–${end}` : ""} · `}
          {workout.kcal ?? 0} kcal
        </span>
      </header>
      {groups.size === 0 ? (
        <p className="text-sm text-muted-foreground">No sets logged.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {[...groups.entries()].map(([name, sets]) => (
            <li key={name} className="min-w-0">
              <p className="truncate text-sm font-medium">{name}</p>
              <p className="text-sm break-words text-muted-foreground tabular-nums">
                {sets.map((s) => formatSet(s)).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
      {workout.notes && <Markdown text={workout.notes} />}
    </article>
  );
}

function formatSet(s: DayWorkout["sets"][number]): string {
  if (s.durationS !== null || s.distanceKm !== null) {
    const parts = [
      s.durationS !== null ? formatDuration(s.durationS) : null,
      s.distanceKm !== null ? `${s.distanceKm} km` : null,
    ];
    return parts.filter(Boolean).join(" / ");
  }
  if (s.weightKg !== null) return `${s.weightKg} kg × ${s.reps ?? 0}`;
  return `${s.reps ?? 0} reps`;
}

function WorkoutSection({
  workouts,
  gymStatus,
  gymSkipReason,
  timezone,
}: {
  workouts: DayWorkout[];
  gymStatus: string | null;
  gymSkipReason: string | null;
  timezone: string;
}) {
  const kcal = workouts.filter((w) => !w.isPlanned).reduce((s, w) => s + (w.kcal ?? 0), 0);
  return (
    <Section
      title="Workout"
      id="day-workout"
      action={workouts.length > 0 ? <span className="text-sm tabular-nums">{kcal} kcal</span> : undefined}
    >
      <div className="flex flex-col gap-3">
        {gymStatus && (
          <p className="text-sm">
            {GYM_LABEL[gymStatus as keyof typeof GYM_LABEL] ?? gymStatus}
            {gymStatus === "skipped" && gymSkipReason ? ` — ${gymSkipReason}` : ""}
          </p>
        )}
        {workouts.length === 0 ? (
          <EmptyState
            icon={Dumbbell}
            title="No workout"
            description="No session was logged on this day."
            className="py-3"
          />
        ) : (
          workouts.map((w) => <WorkoutCard key={w.id} workout={w} timezone={timezone} />)
        )}
      </div>
    </Section>
  );
}

const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
  drink: "Drink",
};

function MealCard({ meal }: { meal: DayMeal }) {
  return (
    <article className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {MEAL_LABEL[meal.type] ?? meal.type}
          {meal.isPlanned && (
            <Badge variant="outline" className="ml-2">
              Planned
            </Badge>
          )}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {Math.round(meal.kcal)} kcal · {Math.round(meal.proteinG)} g protein
        </span>
      </header>
      {meal.thumbs.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto" aria-label="Photos">
          {meal.thumbs.map((t) => (
            <li key={t.id} className="shrink-0">
              {/* Signed URL from a private bucket; next/image would proxy and cache it. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={t.url}
                alt={`${MEAL_LABEL[meal.type] ?? "Meal"} photo`}
                width={72}
                height={72}
                loading="lazy"
                className="size-18 rounded-md object-cover"
              />
            </li>
          ))}
        </ul>
      )}
      {meal.items.length > 0 && (
        <ul className="text-sm">
          {meal.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">
                {i.quantity !== 1 ? `${i.quantity} × ` : ""}
                {i.name}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{Math.round(i.kcal)} kcal</span>
            </li>
          ))}
        </ul>
      )}
      {meal.note && <Markdown text={meal.note} className="text-muted-foreground" />}
    </article>
  );
}

function MealsSection({ meals }: { meals: DayMeal[] }) {
  const eaten = meals.filter((m) => !m.isPlanned);
  const kcal = eaten.reduce((s, m) => s + m.kcal, 0);
  const protein = eaten.reduce((s, m) => s + m.proteinG, 0);
  return (
    <Section
      title="Meals"
      id="day-meals"
      action={
        meals.length > 0 ? (
          <span className="text-sm tabular-nums">
            {Math.round(kcal)} kcal · {Math.round(protein)} g
          </span>
        ) : undefined
      }
    >
      {meals.length === 0 ? (
        <EmptyState icon={Utensils} title="No meals" description="No food was logged on this day." className="py-3" />
      ) : (
        <div className="flex flex-col gap-3">
          {meals.map((m) => (
            <MealCard key={m.id} meal={m} />
          ))}
        </div>
      )}
    </Section>
  );
}

function SpendSection({ detail }: { detail: DayDetail }) {
  const { spends } = detail;
  return (
    <Section
      title="Spent"
      id="day-spend"
      action={
        spends.length > 0 ? (
          <span className="text-sm font-medium tabular-nums">{formatRupees(detail.spendTotalPaise)}</span>
        ) : undefined
      }
    >
      {spends.length === 0 ? (
        <EmptyState
          icon={IndianRupee}
          title="No spends"
          description="Nothing was spent on this day."
          className="py-3"
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Spends">
          {spends.map((s) => (
            <li key={s.id} className="flex min-h-9 items-center gap-3">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: s.category?.color ?? "#64748b" }}
                aria-hidden
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{s.category?.name ?? "No category"}</span>
                {s.note && <span className="truncate text-xs text-muted-foreground">{s.note}</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{s.time}</span>
              <span className="shrink-0 text-right text-sm font-medium tabular-nums">
                {formatRupees(s.amountPaise)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function MoodHabitsSection({ detail }: { detail: DayDetail }) {
  const { day, habits } = detail;
  return (
    <Section title="Mood & habits" id="day-mood">
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-sm text-muted-foreground">Mood</dt>
            <dd className="text-lg font-semibold tabular-nums">{day.mood ? `${day.mood}/5` : "–"}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Energy</dt>
            <dd className="text-lg font-semibold tabular-nums">{day.energy ? `${day.energy}/5` : "–"}</dd>
          </div>
        </dl>
        {habits.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Habits">
            {habits.map((h) => (
              <li key={h.id}>
                <Badge variant={h.done ? "default" : "outline"} className="max-w-full">
                  {h.done ? <Check aria-hidden /> : null}
                  <span className="truncate">{h.name}</span>
                  {h.numeric && h.value !== null && (
                    <span className="tabular-nums opacity-80">{formatHabitProgress(h.numeric, h.value)}</span>
                  )}
                  <span className="sr-only">{h.done ? " (done)" : " (not done)"}</span>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

/** Custom tracker values for the day (FR-HAB-3); hidden when nothing was logged. */
function TrackersSection({ detail }: { detail: DayDetail }) {
  const logged = detail.trackers.filter((t) => t.value !== null);
  if (logged.length === 0) return null;
  return (
    <Section title="Trackers" id="day-trackers">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
        {logged.map((t) => (
          <div key={t.id} className="min-w-0" data-tracker={t.name}>
            <dt className="truncate text-sm text-muted-foreground">{t.name}</dt>
            <dd className="font-medium break-words tabular-nums">{formatTrackerValue(t.type, t.value, t.unit)}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function ReflectionSection({ detail }: { detail: DayDetail }) {
  const { day, notes } = detail;
  const blocks = [
    { label: "What went well", text: day.reflection_well },
    { label: "What didn't", text: day.reflection_bad },
    { label: "What to change", text: day.reflection_change },
    { label: "What worked", text: day.verdict_worked },
    { label: "What didn't work", text: day.verdict_didnt },
  ].filter((b): b is { label: string; text: string } => !!b.text?.trim());
  const empty = blocks.length === 0 && notes.length === 0 && detail.tags.length === 0;
  return (
    <Section title="Reflection & notes" id="day-reflection">
      {empty ? (
        <EmptyState
          icon={NotebookPen}
          title="No reflection"
          description="Nothing was written for this day."
          className="py-3"
        />
      ) : (
        <div className="flex flex-col gap-3">
          {detail.tags.length > 0 && <TagList tags={detail.tags} />}
          {blocks.map((b) => (
            <div key={b.label}>
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{b.label}</h3>
              <Markdown text={b.text} />
            </div>
          ))}
          {notes.length > 0 && (
            <div>
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Notes</h3>
              <ul className="flex flex-col gap-2">
                {notes.map((n) => (
                  <li key={n.id}>
                    <Markdown text={n.body} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

export function BackToHistory({ date }: { date: string }) {
  return (
    <Link
      href={`/history?month=${date.slice(0, 7)}`}
      className="-ml-2 flex min-h-11 w-fit items-center px-2 text-sm text-muted-foreground underline-offset-4 hover:underline"
    >
      ← History
    </Link>
  );
}
