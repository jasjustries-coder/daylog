import type { Metadata } from "next";
import { Suspense } from "react";
import { Download, FileJson, FileSpreadsheet, Images } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ImportPanel } from "@/components/settings/import-panel";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { photoChunkLabel } from "@/lib/data-export";
import { getUserContext } from "@/lib/services/context";
import { listPhotoChunks } from "@/lib/services/export";
import { cn } from "@/lib/utils";
import { BackToSettings } from "../back-link";

export const metadata: Metadata = { title: "Data" };

const download = cn(buttonVariants({ variant: "outline" }), "h-11 justify-start px-4");

export default function Page() {
  return (
    <>
      <BackToSettings />
      <PageHeader title="Data" description="Download everything you have logged, or restore from a JSON export." />
      <div className="flex flex-col gap-6 lg:max-w-2xl">
        <section
          aria-labelledby="export-heading"
          className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <div>
            <h2 id="export-heading" className="font-medium">
              Export
            </h2>
            <p className="text-sm text-muted-foreground">
              JSON is the complete copy and can be restored here. CSV has one file per table, for spreadsheets.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a href="/api/data/export/json" download className={download}>
              <FileJson aria-hidden /> Download JSON
            </a>
            <a href="/api/data/export/csv" download className={download}>
              <FileSpreadsheet aria-hidden /> Download CSV (zip)
            </a>
          </div>
        </section>

        <section
          aria-labelledby="photos-heading"
          className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <div>
            <h2 id="photos-heading" className="font-medium">
              Photos
            </h2>
            <p className="text-sm text-muted-foreground">Full-size photo files, one zip per month.</p>
          </div>
          <Suspense fallback={<Skeleton className="h-11 rounded-lg" />}>
            <PhotoZips />
          </Suspense>
        </section>

        <section
          aria-labelledby="import-heading"
          className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <div>
            <h2 id="import-heading" className="font-medium">
              Restore
            </h2>
            <p className="text-sm text-muted-foreground">
              Choose a Daylog JSON export (up to 25 MB). You see what is in it before anything changes.
            </p>
          </div>
          <ImportPanel />
        </section>
      </div>
    </>
  );
}

async function PhotoZips() {
  const ctx = await getUserContext();
  const chunks = await listPhotoChunks(ctx);
  if (chunks.length === 0) return <p className="text-sm text-muted-foreground">No photos yet.</p>;
  return (
    <ul className="flex flex-col gap-2" aria-label="Photo zips">
      {chunks.map((c) => (
        <li key={c.key}>
          <a href={`/api/data/export/photos/${c.key}`} download className={cn(download, "w-full")}>
            <Images aria-hidden />
            <span className="min-w-0 flex-1 truncate text-left">{photoChunkLabel(c)}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{c.count}</span>
            <Download className="text-muted-foreground" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}
