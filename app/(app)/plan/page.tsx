import type { Metadata } from "next";
import { CalendarPlus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Plan tomorrow" };

export default function PlanPage() {
  return (
    <>
      <PageHeader title="Plan tomorrow" description="Carry over what is left and add tomorrow’s tasks." />
      <EmptyState
        icon={CalendarPlus}
        title="Nothing planned for tomorrow yet"
        description="Planning tasks, carry-over and time blocks arrive with the planner."
      />
    </>
  );
}
