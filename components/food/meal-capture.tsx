"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createMealAction } from "@/components/offline/actions";
import { loadSupabaseClient } from "@/lib/deferred";
import { cn } from "@/lib/utils";
import { queueMealPhoto } from "./photo-queue";
import { requestAutoSuggest } from "./auto-suggest";

/**
 * Camera-first meal logging (FR-FOOD-1, FR-FOOD-4): create the meal, open it, and let the photo
 * compress and upload in the background. With no file, creates a meal without a photo.
 */
export function useStartMeal() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function start(file: File | null) {
    if (pending) return;
    setPending(true);
    try {
      const result = await createMealAction({});
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.queued) {
        // Offline: the meal page cannot load, so stay here; the meal (and its photo) sync later.
        const { createClient } = await loadSupabaseClient();
        const { data } = await createClient().auth.getSession();
        const userId = data.session?.user.id;
        if (file && userId) {
          queueMealPhoto(file, { userId, mealId: result.opId }).catch(() =>
            toast.error("Could not read that photo. Try another one."),
          );
        }
        toast.success("Meal saved on this device", {
          description: "Add its items when you're back online.",
        });
        return;
      }
      // Camera first: the meal screen asks for item suggestions once this photo has uploaded (FR-FOOD-8).
      if (file) requestAutoSuggest(result.data.id);
      router.push(`/meal/${result.data.id}`);
      if (file) {
        queueMealPhoto(file, { userId: result.data.userId, mealId: result.data.id }).catch(() =>
          toast.error("Could not read that photo. Try another one."),
        );
      }
    } catch {
      toast.error("Could not start the meal. Try again.");
    } finally {
      setPending(false);
    }
  }

  return { start, pending };
}

/**
 * A label that opens the rear camera directly (`capture="environment"`); on phones without a camera the
 * file picker opens instead. `onPicked` runs once a photo was chosen.
 */
export function MealCameraLabel({
  children,
  className,
  onPicked,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  onPicked?: () => void;
  "data-quick-add"?: string;
}) {
  const { start, pending } = useStartMeal();
  return (
    <label
      className={cn("cursor-pointer has-focus-visible:ring-3 has-focus-visible:ring-ring/50", className)}
      {...rest}
    >
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={pending}
        aria-label="Take a meal photo"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (!file) return;
          onPicked?.();
          void start(file);
        }}
      />
      {children}
    </label>
  );
}
