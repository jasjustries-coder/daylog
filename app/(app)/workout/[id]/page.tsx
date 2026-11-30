import type { Metadata } from "next";
import { Dumbbell } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Workout" };

export default function WorkoutPage() {
  return (
    <>
      <PageHeader title="Workout" />
      <EmptyState
        icon={Dumbbell}
        title="Workout logging is on its way"
        description="Exercise cards, sets and the kcal estimate arrive with the gym screen."
        action={{ href: "/", label: "Back to Today" }}
      />
    </>
  );
}
