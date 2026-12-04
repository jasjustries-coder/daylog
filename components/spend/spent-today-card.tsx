import type { TodaySectionProps } from "@/components/today/types";
import { getUserContext } from "@/lib/services/context";
import { spendCategories } from "@/lib/services/libraries";
import { lastSpendCategoryId, listSpendsForDay } from "@/lib/services/spends";
import { SpendPanel } from "./spend-panel";

/** "Spent today" card on Today (FR-SPEND-3); also the target of quick-add "Spend" (`/?log=spend`). */
export async function SpentTodayCard({ day, profile }: TodaySectionProps) {
  const ctx = await getUserContext();
  const [spends, categories, lastCategoryId] = await Promise.all([
    listSpendsForDay(ctx, day.id, profile.timezone),
    spendCategories.list(ctx),
    lastSpendCategoryId(ctx),
  ]);
  return (
    <SpendPanel
      date={day.date}
      spends={spends}
      categories={categories.map((c) => ({ id: c.id, name: c.name, color: c.color }))}
      defaultCategoryId={lastCategoryId}
    />
  );
}
