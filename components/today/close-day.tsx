import { reflectionIsEmpty } from "@/lib/journal";
import { isEvening } from "@/lib/time";
import { CloseDayControls } from "./close-day-controls";
import type { TodaySectionProps } from "./types";

/**
 * "Close day" (FR-DAY-3): a full button from 18:00 local time, otherwise tucked behind "Day options".
 * Closing with an empty reflection routes to /reflect. A closed day can be reopened.
 */
export function CloseDay({ day, profile }: TodaySectionProps) {
  return (
    <CloseDayControls
      dayId={day.id}
      closed={day.status === "closed"}
      evening={isEvening(new Date(), profile.timezone, profile.day_start_hour)}
      reflectionEmpty={reflectionIsEmpty(day)}
    />
  );
}
