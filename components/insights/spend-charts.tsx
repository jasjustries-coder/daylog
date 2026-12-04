"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { shortDate } from "@/lib/insights";
import type { SpendInsights } from "@/lib/services/spend-insights";
import { formatRupees, formatRupeesShort, monthLabel } from "@/lib/spend";
import { ChartCard, chartClass, dateAxis, useTooltipTrigger } from "./insights-charts";

/**
 * Spending charts on Insights (FR-SPEND-4): by category, daily trend and monthly totals. Loaded through the same
 * dynamic import as the other charts, so Recharts never ships with Today. Values are paise; labels are ₹.
 */
export default function SpendCharts({ data }: { data: SpendInsights }) {
  const trigger = useTooltipTrigger();
  const empty = data.count === 0;

  const categoryConfig: ChartConfig = Object.fromEntries(
    data.byCategory.map((c, i) => [`s${i}`, { label: c.name, color: c.color ?? "var(--muted-foreground)" }]),
  );
  const categoryRows = data.byCategory.map((c, i) => ({
    key: `s${i}`,
    name: c.name,
    paise: c.paise,
    fill: `var(--color-s${i})`,
  }));
  const dailyConfig = { paise: { label: "Spent", color: "var(--primary)" } } satisfies ChartConfig;
  const money = (value: unknown) => formatRupees(Number(value));

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="spend-insights">
      <ChartCard
        id="spend-category"
        title="Spend by category"
        summary={empty ? undefined : `${formatRupees(data.totalPaise)} in total · ${data.count} spends`}
        empty={empty}
        emptyText="Log a spend from Today to see where your money goes."
      >
        <ChartContainer
          config={categoryConfig}
          className="aspect-auto w-full"
          style={{ height: Math.max(120, categoryRows.length * 40 + 24) }}
        >
          <BarChart data={categoryRows} layout="vertical" margin={{ left: 0, right: 16 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={100} />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent nameKey="key" hideLabel formatter={(v) => money(v)} />}
            />
            <Bar dataKey="paise" radius={4} />
          </BarChart>
        </ChartContainer>
        <ul className="sr-only">
          {data.byCategory.map((c) => (
            <li key={c.categoryId ?? "none"}>
              {c.name}: {formatRupees(c.paise)}
            </li>
          ))}
        </ul>
      </ChartCard>

      <ChartCard
        id="spend-daily"
        title="Daily spend"
        summary={empty ? undefined : `Average ${formatRupees(data.dailyAveragePaise)} a day`}
        empty={empty}
        emptyText="Log a spend from Today to see your daily trend."
      >
        <ChartContainer config={dailyConfig} className={chartClass}>
          <BarChart data={data.days} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis {...dateAxis} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={52}
              tickCount={3}
              tickFormatter={(v: number) => formatRupeesShort(v)}
            />
            <ChartTooltip
              trigger={trigger}
              content={<ChartTooltipContent labelFormatter={(l) => shortDate(String(l))} formatter={(v) => money(v)} />}
            />
            <Bar dataKey="paise" fill="var(--color-paise)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        id="spend-monthly"
        title="Monthly total"
        summary="Spends inside this range, per calendar month"
        empty={empty}
        emptyText="No spends in this range yet."
      >
        <ul className="flex flex-col divide-y">
          {data.months.map((m) => (
            <li key={m.month} className="flex items-center justify-between py-2 text-sm">
              <span>{monthLabel(m.month)}</span>
              <span className="font-medium tabular-nums">{formatRupees(m.paise)}</span>
            </li>
          ))}
        </ul>
      </ChartCard>
    </div>
  );
}
