"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { shortDate } from "@/lib/insights";
import type { Insights } from "@/lib/services/insights";

/**
 * Insights charts (FR-ANL-3). Loaded only on /insights through a dynamic import, so Recharts never ships
 * with Today. Phones get fewer axis labels and tap (not hover) tooltips (FR-MOB-1).
 */

export type ChartData = Pick<
  Insights,
  "days" | "targets" | "averages" | "hoursByCategory" | "gym" | "volumeByMuscleGroup" | "sleepVsMood"
>;

const EMPTY = "Log a few days to see trends.";

function subscribePointer(onChange: () => void) {
  const mq = window.matchMedia("(pointer: coarse)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Touch screens open tooltips on tap; mouse users get hover. */
export function useTooltipTrigger(): "click" | "hover" {
  const coarse = useSyncExternalStore(
    subscribePointer,
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
  return coarse ? "click" : "hover";
}

export function ChartCard({
  title,
  summary,
  empty,
  emptyText = EMPTY,
  children,
  id,
}: {
  title: string;
  summary?: ReactNode;
  empty: boolean;
  emptyText?: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <Card aria-labelledby={`${id}-title`} role="region" data-chart-card={id}>
      <CardHeader>
        <CardTitle className="font-semibold">
          <h2 id={`${id}-title`}>{title}</h2>
        </CardTitle>
        {summary && <CardDescription>{summary}</CardDescription>}
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="flex h-40 items-center justify-center rounded-lg bg-muted/50 px-4 text-center text-sm text-muted-foreground">
            {emptyText}
          </p>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

export const dateAxis = {
  dataKey: "date",
  tickLine: false,
  axisLine: false,
  tickMargin: 8,
  minTickGap: 28,
  interval: "preserveStartEnd" as const,
  tickFormatter: (v: string) => shortDate(v),
};

const weekAxis = { ...dateAxis, dataKey: "week", minTickGap: 20 };

export const chartClass = "aspect-auto h-52 w-full";

const MUSCLE_SHADES = [
  "var(--primary)",
  "color-mix(in oklch, var(--primary) 70%, var(--background))",
  "color-mix(in oklch, var(--primary) 45%, var(--background))",
  "var(--chart-2)",
  "var(--chart-1)",
  "var(--chart-4)",
];

function count<T>(rows: readonly T[], pick: (r: T) => number | null): number {
  return rows.filter((r) => pick(r) !== null).length;
}

export default function InsightsCharts({ data }: { data: ChartData }) {
  const trigger = useTooltipTrigger();
  const { days, targets, averages } = data;

  const scoreConfig = { score: { label: "Score", color: "var(--primary)" } } satisfies ChartConfig;
  const taskConfig = { completionRate: { label: "Completed %", color: "var(--primary)" } } satisfies ChartConfig;
  const kcalConfig = {
    kcalIn: { label: "Eaten", color: "var(--primary)" },
    kcalOut: { label: "Burned (workouts)", color: "var(--chart-2)" },
  } satisfies ChartConfig;
  const proteinConfig = { proteinG: { label: "Protein (g)", color: "var(--primary)" } } satisfies ChartConfig;
  const weightConfig = {
    weightKg: { label: "Weight (kg)", color: "var(--chart-2)" },
    weightAvg7: { label: "7-day average", color: "var(--primary)" },
  } satisfies ChartConfig;
  const gymConfig = { gymDays: { label: "Gym days", color: "var(--primary)" } } satisfies ChartConfig;
  const sleepConfig = { mood: { label: "Mood", color: "var(--primary)" } } satisfies ChartConfig;

  const categoryConfig: ChartConfig = Object.fromEntries(
    data.hoursByCategory.map((c, i) => [`c${i}`, { label: c.name, color: c.color ?? "var(--muted-foreground)" }]),
  );
  const categoryRows = data.hoursByCategory.map((c, i) => ({
    key: `c${i}`,
    name: c.name,
    hours: c.hours,
    fill: `var(--color-c${i})`,
  }));

  const groups = [...new Set(data.volumeByMuscleGroup.map((v) => v.muscleGroup))];
  const groupKey = (g: string) => `g${groups.indexOf(g)}`;
  const volumeConfig: ChartConfig = Object.fromEntries(
    groups.map((g, i) => [groupKey(g), { label: g, color: MUSCLE_SHADES[i % MUSCLE_SHADES.length] }]),
  );
  const volumeRows = [...new Set(data.volumeByMuscleGroup.map((v) => v.week))].map((week) => {
    const row: Record<string, string | number> = { week };
    for (const v of data.volumeByMuscleGroup) if (v.week === week) row[groupKey(v.muscleGroup)] = v.volumeKg;
    return row;
  });

  const totalHours = data.hoursByCategory.reduce((s, c) => s + c.hours, 0);
  const lastWeight = [...days].reverse().find((d) => d.weightKg !== null);
  const lastAvg = [...days].reverse().find((d) => d.weightAvg7 !== null);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard
        id="score"
        title="Day score"
        summary={averages.score === null ? undefined : `Average ${averages.score} / 100`}
        empty={count(days, (d) => d.score) < 2}
      >
        <ChartContainer config={scoreConfig} className={chartClass}>
          <LineChart data={days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={44} tickCount={3} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} />}
            />
            <Line
              dataKey="score"
              type="monotone"
              stroke="var(--color-score)"
              strokeWidth={2}
              dot={false}
              connectNulls
            />
          </LineChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="tasks"
        title="Task completion"
        summary={averages.completionRate === null ? undefined : `${averages.completionRate}% of tasks done`}
        empty={count(days, (d) => d.completionRate) < 2}
      >
        <ChartContainer config={taskConfig} className={chartClass}>
          <BarChart data={days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={44} tickCount={3} unit="%" />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} />}
            />
            <Bar dataKey="completionRate" fill="var(--color-completionRate)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="hours"
        title="Hours tracked by category"
        summary={totalHours > 0 ? `${Math.round(totalHours * 10) / 10} h in total` : undefined}
        empty={categoryRows.length === 0}
        emptyText="Start a timer on a task to see where your hours go."
      >
        <ChartContainer
          config={categoryConfig}
          className="aspect-auto w-full"
          style={{ height: Math.max(120, categoryRows.length * 40 + 24) }}
        >
          <BarChart data={categoryRows} layout="vertical" margin={{ left: 0, right: 16 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={88} />
            <ChartTooltip trigger={trigger} content={<ChartTooltipContent nameKey="key" hideLabel />} />
            <Bar dataKey="hours" radius={4} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="gym"
        title="Gym days per week"
        summary={`Streak ${data.gym.currentStreak} · best ${data.gym.longestStreak} · ${data.gym.totalDays} gym days`}
        empty={data.gym.totalDays === 0}
        emptyText="Log a workout to see your gym weeks."
      >
        <ChartContainer config={gymConfig} className={chartClass}>
          <BarChart data={data.gym.weeks} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...weekAxis} />
            <YAxis domain={[0, 7]} allowDecimals={false} tickLine={false} axisLine={false} width={44} tickCount={3} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => `Week of ${shortDate(String(l))}`} />}
            />
            <Bar dataKey="gymDays" fill="var(--color-gymDays)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="volume"
        title="Volume per muscle group"
        summary="Sets × reps × kg, per week"
        empty={volumeRows.length === 0}
        emptyText="Log strength sets with reps and kg to see weekly volume."
      >
        <ChartContainer config={volumeConfig} className={chartClass}>
          <BarChart data={volumeRows} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...weekAxis} />
            <YAxis tickLine={false} axisLine={false} width={52} tickCount={3} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => `Week of ${shortDate(String(l))}`} />}
            />
            <ChartLegend content={<ChartLegendContent />} />
            {groups.map((g) => (
              <Bar key={g} dataKey={groupKey(g)} stackId="v" fill={`var(--color-${groupKey(g)})`} />
            ))}
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="kcal"
        title="Calories in vs out"
        summary={
          averages.kcalIn === null
            ? undefined
            : `Average ${averages.kcalIn} kcal eaten${targets.kcal ? ` · target ${targets.kcal}` : ""}`
        }
        empty={count(days, (d) => d.kcalIn) < 2}
      >
        <ChartContainer config={kcalConfig} className={chartClass}>
          <ComposedChart data={days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis tickLine={false} axisLine={false} width={52} tickCount={4} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} />}
            />
            <Bar dataKey="kcalIn" fill="var(--color-kcalIn)" radius={[3, 3, 0, 0]} />
            <Line
              dataKey="kcalOut"
              type="monotone"
              stroke="var(--color-kcalOut)"
              strokeWidth={2}
              dot={false}
              connectNulls
            />
            {targets.kcal && (
              <ReferenceLine
                y={targets.kcal}
                stroke="var(--foreground)"
                strokeDasharray="4 4"
                label={{ value: "Target", position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 11 }}
              />
            )}
          </ComposedChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="protein"
        title="Protein vs target"
        summary={
          averages.proteinG === null
            ? undefined
            : `Average ${averages.proteinG} g${targets.proteinG ? ` · target ${targets.proteinG} g` : ""}`
        }
        empty={count(days, (d) => d.proteinG) < 2}
      >
        <ChartContainer config={proteinConfig} className={chartClass}>
          <BarChart data={days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis tickLine={false} axisLine={false} width={44} tickCount={4} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} />}
            />
            <Bar dataKey="proteinG" fill="var(--color-proteinG)" radius={[3, 3, 0, 0]} />
            {targets.proteinG && (
              <ReferenceLine
                y={targets.proteinG}
                stroke="var(--foreground)"
                strokeDasharray="4 4"
                label={{ value: "Target", position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 11 }}
              />
            )}
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="weight"
        title="Weight trend"
        summary={
          lastWeight
            ? `Latest ${lastWeight.weightKg} kg${lastAvg?.weightAvg7 != null ? ` · 7-day average ${lastAvg.weightAvg7.toFixed(1)} kg` : ""}`
            : undefined
        }
        empty={count(days, (d) => d.weightKg) < 2}
      >
        <ChartContainer config={weightConfig} className={chartClass}>
          <LineChart data={days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis
              domain={["dataMin - 1", "dataMax + 1"]}
              tickLine={false}
              axisLine={false}
              width={52}
              tickCount={4}
              tickFormatter={(v: number) => v.toFixed(0)}
            />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} />}
            />
            <Line
              dataKey="weightKg"
              stroke="var(--color-weightKg)"
              strokeWidth={0}
              dot={{ r: 2.5, fill: "var(--color-weightKg)" }}
              isAnimationActive={false}
            />
            <Line
              dataKey="weightAvg7"
              type="monotone"
              stroke="var(--color-weightAvg7)"
              strokeWidth={2}
              dot={false}
              connectNulls
            />
          </LineChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="sleep"
        title="Sleep vs next-day mood"
        summary="Hours slept the night before, and that day's mood"
        empty={data.sleepVsMood.length < 3}
      >
        <ChartContainer config={sleepConfig} className={chartClass}>
          <ScatterChart margin={{ left: 0, right: 8, top: 8, bottom: 4 }}>
            <CartesianGrid />
            <XAxis
              type="number"
              dataKey="sleepHours"
              name="Sleep"
              unit=" h"
              domain={[0, "dataMax + 1"]}
              tickLine={false}
              axisLine={false}
              tickCount={5}
            />
            <YAxis
              type="number"
              dataKey="mood"
              name="Mood"
              domain={[1, 5]}
              ticks={[1, 2, 3, 4, 5]}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <ZAxis range={[40, 40]} />
            <ChartTooltip
              trigger={trigger}
              content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(_v, _n, item) => {
                    const p = item.payload as { date: string; sleepHours: number; mood: number };
                    return `${shortDate(p.date)}: ${p.sleepHours} h, mood ${p.mood}/5`;
                  }}
                />
              }
            />
            <Scatter data={data.sleepVsMood} fill="var(--color-mood)" fillOpacity={0.7} />
          </ScatterChart>
        </ChartContainer>
      </ChartCard>
    </div>
  );
}
