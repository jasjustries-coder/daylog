import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TemplatesEditor } from "@/components/settings/templates-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/services/context";
import { exercises } from "@/lib/services/libraries";
import { listTemplates } from "@/lib/services/templates";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Templates" };

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Templates" description="Sessions you repeat, like “Push day”. Start one from Today." />
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const ctx = await getUserContext();
  const [items, library] = await Promise.all([listTemplates(ctx), exercises.list(ctx)]);
  return (
    <TemplatesEditor
      items={items}
      library={library
        .map((x) => ({ id: x.id, name: x.name, type: x.type, muscle_group: x.muscle_group, met: Number(x.met) }))
        .sort((a, b) => a.name.localeCompare(b.name))}
    />
  );
}
