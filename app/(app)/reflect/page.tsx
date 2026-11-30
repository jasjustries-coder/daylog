import type { Metadata } from "next";
import { NotebookPen } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Reflect" };

export default function ReflectPage() {
  return (
    <>
      <PageHeader title="Reflect" description="What went well, what didn’t, and what changes tomorrow." />
      <EmptyState
        icon={NotebookPen}
        title="No reflection yet"
        description="The three prompts, mood and energy arrive with the reflection screen."
        action={{ href: "/", label: "Back to Today" }}
      />
    </>
  );
}
