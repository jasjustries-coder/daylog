"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RANGE_LABELS, RANGE_PRESETS, rangeHref, type ResolvedRange } from "@/lib/insights";
import { cn } from "@/lib/utils";

/** Range picker (FR-ANL-2): presets are plain links; Custom opens two date fields. State lives in the URL. */
export function RangePicker({ range, today }: { range: ResolvedRange; today: string }) {
  const [customOpen, setCustomOpen] = useState(range.kind === "custom");

  const item = (active: boolean) =>
    cn(
      buttonVariants({ variant: active ? "default" : "ghost" }),
      "h-11 flex-1 px-2 sm:h-9 sm:flex-none sm:px-3",
      !active && "text-muted-foreground",
    );

  return (
    <div className="flex flex-col gap-3">
      <nav aria-label="Date range" className="flex gap-1 rounded-xl bg-muted p-1">
        {RANGE_PRESETS.map((p) => (
          <Link
            key={p}
            href={rangeHref({ kind: p })}
            aria-current={range.kind === p ? "page" : undefined}
            className={item(range.kind === p)}
            onClick={() => setCustomOpen(false)}
          >
            <span className="sm:hidden">{p}</span>
            <span className="hidden sm:inline">{RANGE_LABELS[p]}</span>
          </Link>
        ))}
        <button
          type="button"
          aria-expanded={customOpen}
          aria-controls="custom-range"
          className={item(range.kind === "custom")}
          onClick={() => setCustomOpen((o) => !o)}
        >
          {RANGE_LABELS.custom}
        </button>
      </nav>

      {customOpen && (
        <form
          id="custom-range"
          action="/insights"
          method="get"
          className="flex flex-wrap items-end gap-3 rounded-xl bg-card p-3 ring-1 ring-foreground/10"
        >
          <input type="hidden" name="range" value="custom" />
          <div className="flex min-w-36 flex-1 flex-col gap-1.5">
            <Label htmlFor="range-from">From</Label>
            <Input
              id="range-from"
              name="from"
              type="date"
              required
              max={today}
              defaultValue={range.from}
              className="h-11"
            />
          </div>
          <div className="flex min-w-36 flex-1 flex-col gap-1.5">
            <Label htmlFor="range-to">To</Label>
            <Input id="range-to" name="to" type="date" required max={today} defaultValue={range.to} className="h-11" />
          </div>
          <Button type="submit" className="h-11 px-4">
            Show
          </Button>
        </form>
      )}
    </div>
  );
}
