import Link from "next/link";
import { Gauge } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { getUserContext } from "@/lib/services/context";
import { listTrackerValues } from "@/lib/services/trackers";
import { Section } from "./section";
import { TrackerFields } from "./tracker-fields";
import type { TodaySectionProps } from "./types";

/** Custom trackers for today (FR-HAB-3): one quick control per active tracker. */
export async function TrackersCard({ day }: TodaySectionProps) {
  const ctx = await getUserContext();
  const trackers = (await listTrackerValues(ctx, day.id)).filter((t) => t.active);
  return (
    <Section
      title="Trackers"
      id="trackers"
      action={
        trackers.length > 0 ? (
          <Link
            href="/settings/trackers"
            className="flex min-h-11 items-center px-2 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            Manage
          </Link>
        ) : undefined
      }
    >
      {trackers.length === 0 ? (
        <EmptyState
          icon={Gauge}
          title="No trackers yet"
          description="Track anything else per day, like caffeine cups or “Meditated”."
          action={{ href: "/settings/trackers", label: "Add a tracker" }}
        />
      ) : (
        <TrackerFields dayId={day.id} trackers={trackers} />
      )}
    </Section>
  );
}
