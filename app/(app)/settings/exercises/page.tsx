import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { ExercisesEditor } from "@/components/settings/exercises-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { exercises } from "@/lib/services/libraries";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Exercises" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Exercises" description="MET values drive the kcal estimate for workouts." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await exercises.list(ctx);
  return <ExercisesEditor items={items} />;
}
