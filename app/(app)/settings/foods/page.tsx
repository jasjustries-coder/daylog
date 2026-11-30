import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FoodsEditor } from "@/components/settings/foods-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { foods } from "@/lib/services/libraries";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "My Foods" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="My Foods" description="Save once, log with one tap. Sorted by how often you use them." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await foods.list(ctx);
  return <FoodsEditor items={items} />;
}
