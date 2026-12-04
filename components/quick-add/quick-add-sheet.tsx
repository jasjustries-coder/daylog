"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { addWaterTodayAction } from "@/components/offline/actions";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { MealCameraLabel } from "@/components/food/meal-capture";
import { DayPhotoCameraLabel } from "@/components/photos/day-photo-capture";
import { openSpendSheet } from "@/components/spend/open-spend";
import { cn } from "@/lib/utils";
import { WATER_STEP_ML } from "@/lib/water";
import { QUICK_ADD_ACTIONS } from "./actions";

/** Quick-add Water (FR-FOOD-6): logs 250 ml on today's day, with Undo. */
async function addWater() {
  const result = await addWaterTodayAction(WATER_STEP_ML);
  if (!result.ok) {
    toast.error(result.error);
    return;
  }
  toast.success(`Added ${WATER_STEP_ML} ml water`, {
    description: result.queued
      ? "Saved on this device. It syncs when you're back online."
      : `${result.data.water_ml}${result.data.target_ml ? ` / ${result.data.target_ml}` : ""} ml today`,
    duration: 5000,
    action: {
      label: "Undo",
      onClick: async () => {
        const undone = await addWaterTodayAction(-WATER_STEP_ML);
        if (!undone.ok) toast.error(undone.error);
      },
    },
  });
}

const ROW =
  "flex min-h-14 items-center gap-4 rounded-xl px-3 py-2 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";

/** Floating + button on Today that opens the quick-add bottom sheet (≤ 3 taps to log anything common). */
export function QuickAddSheet() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick add"
        className={cn(
          "fixed right-[max(1rem,env(safe-area-inset-right))] z-40 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform",
          "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))]",
          "hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95",
        )}
      >
        <Plus className="size-7" aria-hidden />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[85dvh] w-full max-w-lg rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="pb-0">
            <SheetTitle>Quick add</SheetTitle>
            <SheetDescription>Log something for today.</SheetDescription>
          </SheetHeader>
          <ul className="grid gap-1 px-2 pb-2">
            {QUICK_ADD_ACTIONS.map(({ id, label, description, icon: Icon, href, ready }) => {
              const content = (
                <>
                  <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{label}</span>
                    <span className="truncate text-sm text-muted-foreground">{description}</span>
                  </span>
                  {!ready && <Badge variant="secondary">Soon</Badge>}
                </>
              );
              return (
                <li key={id}>
                  {id === "meal" && ready ? (
                    // Camera first (FR-FOOD-4): opens the rear camera straight from the sheet.
                    <MealCameraLabel data-quick-add={id} className={ROW} onPicked={() => setOpen(false)}>
                      {content}
                    </MealCameraLabel>
                  ) : id === "photo" && ready ? (
                    <DayPhotoCameraLabel data-quick-add={id} className={ROW} onPicked={() => setOpen(false)}>
                      {content}
                    </DayPhotoCameraLabel>
                  ) : id === "spend" && ready ? (
                    // Opens the Today card's spend sheet in place: no navigation, so it is instant and works offline.
                    <button
                      type="button"
                      data-quick-add={id}
                      className={cn(ROW, "w-full text-left")}
                      onClick={() => {
                        setOpen(false);
                        openSpendSheet();
                      }}
                    >
                      {content}
                    </button>
                  ) : id === "water" && ready ? (
                    <button
                      type="button"
                      data-quick-add={id}
                      className={cn(ROW, "w-full text-left")}
                      onClick={() => {
                        setOpen(false);
                        void addWater();
                      }}
                    >
                      {content}
                    </button>
                  ) : (
                    <Link href={href} onClick={() => setOpen(false)} data-quick-add={id} className={ROW}>
                      {content}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
