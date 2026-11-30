"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Bottom sheet that stays above the on-screen keyboard (FR-MOB-5), like the settings editors. */
export function BottomSheet({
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
        <SheetHeader className="pb-0">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className={description ? undefined : "sr-only"}>
            {description ?? "Fill in the fields and save."}
          </SheetDescription>
        </SheetHeader>
        <div className="px-4">{open && children}</div>
      </SheetContent>
    </Sheet>
  );
}
