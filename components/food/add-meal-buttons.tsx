"use client";

import { Camera, Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MealCameraLabel, useStartMeal } from "./meal-capture";

/** Today's food card actions: camera first, or a meal without a photo. */
export function AddMealButtons() {
  const { start, pending } = useStartMeal();
  return (
    <div className="grid grid-cols-2 gap-2">
      <MealCameraLabel className={cn(buttonVariants({ variant: "default" }), "h-11 gap-2")}>
        <Camera aria-hidden /> Snap meal
      </MealCameraLabel>
      <Button variant="outline" className="h-11 gap-2" disabled={pending} onClick={() => void start(null)}>
        <Plus aria-hidden /> Without photo
      </Button>
    </div>
  );
}
