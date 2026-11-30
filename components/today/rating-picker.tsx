"use client";

import { cn } from "@/lib/utils";

/** 1–5 picker as a radio group of 44px buttons (FR-JRNL-2). Tapping the current value clears it. */
export function RatingPicker({
  label,
  value,
  onChange,
  low,
  high,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  low: string;
  high: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted-foreground tabular-nums">{value ? `${value}/5` : "–"}</span>
      </div>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${label} ${n} of 5`}
            onClick={() => onChange(value === n ? null : n)}
            className={cn(
              "h-11 rounded-lg border text-base font-medium tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              value === n ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted",
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground" aria-hidden>
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}
