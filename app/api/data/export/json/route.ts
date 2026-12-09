import { attachment, NO_STORE, unauthorized } from "@/lib/data-http";
import { exportFileName } from "@/lib/data-export";
import { getRouteUserContext } from "@/lib/services/context";
import { exportAllData, exportDate } from "@/lib/services/export";

/** Settings → Data → Download JSON (FR-SET-3): every table, with the manifest fields at the top. */
export async function GET() {
  const ctx = await getRouteUserContext();
  if (!ctx) return unauthorized();
  const [data, date] = await Promise.all([exportAllData(ctx), exportDate(ctx)]);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": attachment(exportFileName("json", date)),
    },
  });
}
