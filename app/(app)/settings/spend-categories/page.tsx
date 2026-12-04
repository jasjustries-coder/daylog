import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CategoriesEditor } from "@/components/settings/categories-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { spendCategories } from "@/lib/services/libraries";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Spend categories" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Spend categories" description="Pick one when you log a spend. Colours show as small dots." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await spendCategories.list(ctx);
  return <CategoriesEditor items={items} kind="spend" />;
}
