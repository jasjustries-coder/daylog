import type { DailySummary, Day } from "@/lib/services/days";
import type { Profile } from "@/lib/services/profile";

/** Props every Today section receives. Feature slices may fetch more inside their own section. */
export type TodaySectionProps = {
  day: Day;
  today: string;
  summary: DailySummary | null;
  profile: Profile;
};
