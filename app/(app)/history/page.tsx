import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <>
      <PageHeader title="History" description="Every day, coloured by its score." />
      <EmptyState
        icon={CalendarDays}
        title="No history yet"
        description="Your month calendar fills in as you log days. Tap a date to see the whole day."
      />
    </>
  );
}
