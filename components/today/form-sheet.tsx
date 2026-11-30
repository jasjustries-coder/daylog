"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * Bottom sheet for forms on every screen size (PRD §6: forms in bottom sheets on phones). Sits above the
 * on-screen keyboard through `--keyboard-inset` (FR-MOB-5) and scrolls when taller than the viewport.
 */
export function FormSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto w-full max-w-lg overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        style={{
          bottom: "var(--keyboard-inset, 0px)",
          maxHeight: "calc(100dvh - var(--keyboard-inset, 0px) - 2rem)",
        }}
      >
        <SheetHeader className="pr-12 pb-0">
          <SheetTitle className="break-words">{title}</SheetTitle>
          <SheetDescription className={description ? undefined : "sr-only"}>
            {description ?? "Fill in the fields and save."}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-4">{open && children}</div>
      </SheetContent>
    </Sheet>
  );
}
