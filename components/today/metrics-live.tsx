"use client";

import { useMemo } from "react";
import { usePendingOps } from "@/components/offline/sync";
import { overlayMetrics } from "@/lib/offline-overlay";
import type { DayMetrics } from "@/lib/services/metrics";
import { MetricsSummary } from "./metrics-summary";

/** Today's metrics row with a save queued offline applied (FR-MOB-7). */
export function LiveMetricsSummary({ dayId, metrics }: { dayId: string; metrics: DayMetrics | null }) {
  const ops = usePendingOps();
  const shown = useMemo(() => overlayMetrics(metrics, ops, dayId), [metrics, ops, dayId]);
  return <MetricsSummary metrics={shown} />;
}
