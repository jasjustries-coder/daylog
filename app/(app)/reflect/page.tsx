import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { DayNotes } from "@/components/reflect/day-notes";
import { ReflectionForm } from "@/components/reflect/reflection-form";
import { CloseDayControls } from "@/components/today/close-day-controls";
import { formatLongDate } from "@/components/today/day-header";
import { MoodEnergyPicker } from "@/components/today/mood-energy-picker";
import { Section } from "@/components/today/section";
import { TagInput } from "@/components/tags/tag-input";
import { Skeleton } from "@/components/ui/skeleton";
import { reflectionIsEmpty } from "@/lib/journal";
import { getUserContext } from "@/lib/services/context";
import { getOrCreateToday } from "@/lib/services/days";
import { listNotes } from "@/lib/services/journal";
import { listTags, listTagsFor } from "@/lib/services/tags";

export const metadata: Metadata = { title: "Reflect" };

export default function ReflectPage() {
  return (
    <>
      <PageHeader title="Reflect" description="What went well, what didn’t, and what changes tomorrow." />
      <Suspense fallback={<ReflectSkeleton />}>
        <Reflect />
      </Suspense>
    </>
  );
}

/** End-of-day reflection for today (FR-JRNL-1–5): prompts, verdicts, mood, energy, tags, notes, close day. */
async function Reflect() {
  const ctx = await getUserContext();
  const { day, today } = await getOrCreateToday(ctx);
  const [notes, allTags, dayTags] = await Promise.all([
    listNotes(ctx, "day", [day.id]),
    listTags(ctx),
    listTagsFor(ctx, "day", [day.id]),
  ]);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Section title={`Reflection · ${formatLongDate(today)}`} id="reflection">
        <ReflectionForm
          dayId={day.id}
          initial={{
            reflection_well: day.reflection_well ?? "",
            reflection_bad: day.reflection_bad ?? "",
            reflection_change: day.reflection_change ?? "",
            verdict_worked: day.verdict_worked ?? "",
            verdict_didnt: day.verdict_didnt ?? "",
          }}
        />
      </Section>
      <div className="flex flex-col gap-4">
        <Section title="Mood & energy" id="reflect-mood">
          <MoodEnergyPicker dayId={day.id} mood={day.mood} energy={day.energy} />
        </Section>
        <Section title="Day tags" id="reflect-tags">
          <TagInput
            entityType="day"
            entityId={day.id}
            tags={dayTags[day.id] ?? []}
            allTags={allTags}
            label="Tags for today"
          />
        </Section>
        <Section title="Notes" id="reflect-notes">
          <DayNotes dayId={day.id} notes={notes} />
        </Section>
        <CloseDayControls
          dayId={day.id}
          closed={day.status === "closed"}
          evening
          reflectionEmpty={reflectionIsEmpty(day)}
          showReflectLink={false}
        />
      </div>
    </div>
  );
}

function ReflectSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading reflection">
      <Skeleton className="h-80 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
