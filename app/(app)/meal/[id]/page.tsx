import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { MealEditor } from "@/components/food/meal-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { foods } from "@/lib/services/libraries";
import { getMealDetail } from "@/lib/services/meals";
import { getPhotoAiStatus } from "@/lib/services/photo-ai";

export const metadata: Metadata = { title: "Meal" };

/** Meal screen (PRD §6): photos, type, time, note, items with macros, My Foods and scale buttons. */
export default function MealPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<MealSkeleton />}>
      <Meal params={params} />
    </Suspense>
  );
}

async function Meal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getUserContext();
  const [detail, library, photoAi] = await Promise.all([
    getMealDetail(ctx, id),
    foods.list(ctx),
    getPhotoAiStatus(ctx),
  ]);
  if (!detail) notFound();
  return (
    <MealEditor
      key={detail.meal.id}
      meal={detail.meal}
      date={detail.date}
      time={detail.time}
      items={detail.items}
      photos={detail.photos}
      foods={library}
      photoAi={photoAi.configured && photoAi.enabled}
    />
  );
}

function MealSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading meal">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-48 rounded-xl" />
    </div>
  );
}
