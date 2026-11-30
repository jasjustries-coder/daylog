"use client";

import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  id,
  label,
  error,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Text input sized for touch (44px) at 16px so iOS does not zoom. */
export function TextInput({ className, ...props }: ComponentProps<typeof Input>) {
  return <Input className={cn("h-11 text-base", className)} {...props} />;
}

/** Numeric input that opens the numeric keypad on phones. Value is the raw string. */
export function NumberInput({
  decimal = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "inputMode"> & { decimal?: boolean }) {
  return (
    <Input
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      autoComplete="off"
      className={cn("h-11 text-base tabular-nums", className)}
      {...props}
    />
  );
}

/** Native select: best on phones, and keeps the 16px font. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
        className,
      )}
      {...props}
    />
  );
}

/** "" → null, "12.5" → 12.5, "abc" → NaN (Zod then reports it). */
export function toNumberOrNull(value: string): number | null {
  const v = value.trim().replace(",", ".");
  if (v === "") return null;
  return Number(v);
}

export function numberToString(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}
