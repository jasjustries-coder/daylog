import type { Metadata } from "next";
import { Suspense } from "react";
import { TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes, type UsageMeter } from "@/lib/data-export";
import { tableLabel } from "@/lib/data-import";
import { USAGE_WARN_RATIO } from "@/lib/free-tier";
import { getUserContext } from "@/lib/services/context";
import { getUsage } from "@/lib/services/usage";
import { cn } from "@/lib/utils";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Storage & usage" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Storage & usage" description="How much of the Supabase free tier Daylog uses." />
      <Suspense fallback={<Skeleton className="h-64 rounded-xl lg:max-w-2xl" />}>
        <UsageView />
      </Suspense>
    </>
  );
}

const TOP_TABLES = 8;

async function UsageView() {
  const ctx = await getUserContext();
  const usage = await getUsage(ctx.db);
  const warnPercent = Math.round(USAGE_WARN_RATIO * 100);
  return (
    <div className="flex flex-col gap-6 lg:max-w-2xl">
      {usage.warn && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl bg-destructive/10 p-4 text-sm text-destructive ring-1 ring-destructive/30"
        >
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p>
            Daylog is using {warnPercent}% or more of a free-tier limit. Download an export, then delete old photos or
            data you no longer need.
          </p>
        </div>
      )}

      <section
        aria-labelledby="meters-heading"
        className="flex flex-col gap-5 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      >
        <h2 id="meters-heading" className="sr-only">
          Limits
        </h2>
        <Meter label="Database" meter={usage.database} note="Text and numbers only; photos live in Storage." />
        <Meter
          label="Photo storage"
          meter={usage.storage}
          note={`${usage.photoFiles.toLocaleString("en-IN")} files, ${formatBytes(usage.storageMine)} yours. Max 50 MB per file.`}
        />
      </section>

      <section
        aria-labelledby="tables-heading"
        className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      >
        <h2 id="tables-heading" className="font-medium">
          Biggest tables
        </h2>
        <ul className="flex flex-col divide-y divide-border text-sm" aria-label="Rows per table">
          {usage.tables.slice(0, TOP_TABLES).map((t) => (
            <li key={t.table} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate">{tableLabel(t.table)}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {t.rows.toLocaleString("en-IN")} rows · {formatBytes(t.bytes)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Meter({ label, meter, note }: { label: string; meter: UsageMeter; note: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">{label}</span>
        <span className="text-sm tabular-nums">
          <span className={cn(meter.warn && "font-semibold text-destructive")}>{formatBytes(meter.used)}</span>
          <span className="text-muted-foreground">
            {" "}
            of {formatBytes(meter.limit)} · {meter.percent}%
          </span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label} used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={meter.percent}
        aria-valuetext={`${meter.percent}% of ${formatBytes(meter.limit)}`}
        className="h-3 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn("h-full rounded-full", meter.warn ? "bg-destructive" : "bg-primary")}
          style={{ width: `${Math.max(meter.percent, meter.used > 0 ? 1 : 0)}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
