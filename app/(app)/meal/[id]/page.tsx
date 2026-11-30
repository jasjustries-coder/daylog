import type { Metadata } from "next";
import { Camera } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Meal" };

export default function MealPage() {
  return (
    <>
      <PageHeader title="Meal" />
      <EmptyState
        icon={Camera}
        title="Meal logging is on its way"
        description="Photo, items with macros and My Foods search arrive with the food screen."
        action={{ href: "/", label: "Back to Today" }}
      />
    </>
  );
}
