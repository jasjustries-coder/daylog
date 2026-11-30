import type { Metadata } from "next";
import { ChartLine } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Insights" };

export default function InsightsPage() {
  return (
    <>
      <PageHeader title="Insights" />
      <EmptyState
        icon={ChartLine}
        title="Insights arrive in Phase 3"
        description="Keep logging: score trends and the “What works” panel need a few weeks of days."
      />
    </>
  );
}
