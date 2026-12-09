import { attachment, NO_STORE, unauthorized } from "@/lib/data-http";
import { exportFileName } from "@/lib/data-export";
import { getRouteUserContext } from "@/lib/services/context";
import { exportCsvZip, exportDate } from "@/lib/services/export";

/** Settings → Data → Download CSV (zip) (FR-SET-3): one CSV per table plus manifest.json. */
export async function GET() {
  const ctx = await getRouteUserContext();
  if (!ctx) return unauthorized();
  const [zip, date] = await Promise.all([exportCsvZip(ctx), exportDate(ctx)]);
  return new Response(new Blob([zip as Uint8Array<ArrayBuffer>]), {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/zip",
      "Content-Disposition": attachment(exportFileName("csv", date)),
    },
  });
}
