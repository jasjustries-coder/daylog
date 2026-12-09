"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { saveTodayMetrics } from "@/components/offline/actions";
import { loadDayEntrySchemas } from "@/lib/deferred";
import type { DayMetrics } from "@/lib/services/metrics";
import { fromMetricsDraft, MetricsFields, toMetricsDraft } from "./metrics-fields";

/** Quick-add "Metric" links to `/?log=metric`; this opens the sheet for that and clears the param on close. */
export const METRIC_QUERY = { key: "log", value: "metric" } as const;

export function MetricsSheet({ dayId, metrics }: { dayId: string; metrics: DayMetrics | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get(METRIC_QUERY.key) === METRIC_QUERY.value;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => toMetricsDraft(metrics));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  // Opening from the quick-add link: open once per request (state adjusted during render), then drop the param.
  const [handled, setHandled] = useState(false);
  if (requested !== handled) {
    setHandled(requested);
    if (requested) {
      setDraft(toMetricsDraft(metrics));
      setErrors({});
      setOpen(true);
    }
  }
  useEffect(() => {
    if (requested) router.replace(pathname, { scroll: false });
  }, [requested, router, pathname]);

  function openSheet() {
    setDraft(toMetricsDraft(metrics));
    setErrors({});
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input = fromMetricsDraft(draft);
    const { dayMetricsSchema } = await loadDayEntrySchemas();
    const parsed = dayMetricsSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setPending(true);
    try {
      const result = await saveTodayMetrics(dayId, input);
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
        return;
      }
      toast.success("Metrics saved");
      setOpen(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="outline" className="h-11 px-4" onClick={openSheet}>
        {metrics ? "Edit" : "Log"}
        <span className="sr-only"> body metrics</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto w-full max-w-lg overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{
            bottom: "var(--keyboard-inset, 0px)",
            maxHeight: "calc(100dvh - var(--keyboard-inset, 0px) - 2rem)",
          }}
        >
          <SheetHeader className="pb-0">
            <SheetTitle>Body metrics</SheetTitle>
            <SheetDescription>Today&apos;s weight, sleep and steps. Leave a field empty to skip it.</SheetDescription>
          </SheetHeader>
          <form className="flex flex-col gap-4 px-4" onSubmit={submit} noValidate>
            <MetricsFields draft={draft} onChange={setDraft} errors={errors} idPrefix="today-metrics" />
            <Button type="submit" className="h-11" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
