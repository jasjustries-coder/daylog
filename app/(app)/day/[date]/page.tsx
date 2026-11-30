import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { formatLongDate } from "@/components/today/day-header";
import { Skeleton } from "@/components/ui/skeleton";
import { isIsoDate } from "@/lib/day";

export default function DayPage({ params }: PageProps<"/day/[date]">) {
  return (
    <Suspense fallback={<Skeleton className="h-8 w-56" />}>
      <DayView params={params} />
    </Suspense>
  );
}

async function DayView({ params }: { params: PageProps<"/day/[date]">["params"] }) {
  const { date } = await params;
  if (!isIsoDate(date)) notFound();
  return (
    <>
      <header>
        <p className="text-sm text-muted-foreground">Day view</p>
        <h1 className="text-2xl font-semibold tracking-tight">{formatLongDate(date)}</h1>
      </header>
      <EmptyState
        icon={CalendarDays}
        title="Nothing to show yet"
        description="Plan vs actual, time, workout, meals and reflection for this date arrive with the History view."
        action={{ href: "/history", label: "Back to History" }}
      />
    </>
  );
}
