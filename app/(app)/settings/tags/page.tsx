import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TagsEditor } from "@/components/settings/tags-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { listTagsWithUses } from "@/lib/services/tags";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Tags" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Tags" description="Tags on days, tasks and notes. Filter History by tag." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await listTagsWithUses(ctx);
  return <TagsEditor items={items} />;
}
