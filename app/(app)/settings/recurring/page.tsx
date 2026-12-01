import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { RecurringEditor } from "@/components/settings/recurring-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { categories } from "@/lib/services/libraries";
import { listRules } from "@/lib/services/recurring";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Recurring tasks" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Recurring tasks" description="Added to each matching day’s plan when the day is created." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const [rules, cats] = await Promise.all([listRules(ctx), categories.list(ctx)]);
  return <RecurringEditor items={rules} categories={cats.map((c) => ({ id: c.id, name: c.name, color: c.color }))} />;
}
