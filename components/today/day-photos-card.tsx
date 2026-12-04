import { DayPhotos } from "@/components/photos/day-photos";
import { getUserContext } from "@/lib/services/context";
import { listPhotos, signPhotos } from "@/lib/services/photos";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Today's "Day photo" card (FR-GYM-9): one or more photos of the day with optional captions. */
export async function DayPhotosCard({ day }: TodaySectionProps) {
  const ctx = await getUserContext();
  const photos = await signPhotos(ctx, await listPhotos(ctx, "day", [day.id]), true);
  return (
    <Section title="Day photo" id="day-photos">
      <DayPhotos dayId={day.id} userId={day.user_id} date={day.date} photos={photos} isToday />
    </Section>
  );
}
