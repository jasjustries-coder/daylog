import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TrackersEditor } from "@/components/settings/trackers-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { trackers } from "@/lib/services/libraries";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Trackers" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Trackers" description="Your own daily fields, set from the Trackers card on Today." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const items = await trackers.list(ctx);
  return <TrackersEditor items={items} />;
}
