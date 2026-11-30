import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { HabitsEditor } from "@/components/settings/habits-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { habits } from "@/lib/services/libraries";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Habits" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Habits" description="Checked off once a day on Today." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await habits.list(ctx);
  return <HabitsEditor items={items} />;
}
