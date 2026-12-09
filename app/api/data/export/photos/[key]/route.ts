import { attachment, NO_STORE, unauthorized } from "@/lib/data-http";
import { isPhotoChunkKey } from "@/lib/data-export";
import { getRouteUserContext } from "@/lib/services/context";
import { photoZipStream } from "@/lib/services/export";

/** Settings → Data → Photos: one month (or part) of photo files, streamed as a zip (FR-SET-3). */
export async function GET(_request: Request, { params }: RouteContext<"/api/data/export/photos/[key]">) {
  const { key } = await params;
  const ctx = await getRouteUserContext();
  if (!ctx) return unauthorized();
  if (!isPhotoChunkKey(key)) {
    return Response.json({ ok: false, error: "Unknown photo zip." }, { status: 404, headers: NO_STORE });
  }
  const stream = await photoZipStream(ctx, key);
  if (!stream) {
    return Response.json({ ok: false, error: "No photos for that month." }, { status: 404, headers: NO_STORE });
  }
  return new Response(stream, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/zip",
      "Content-Disposition": attachment(`daylog-photos-${key}.zip`),
    },
  });
}

// Downloading a month of photos from Storage can take a while on the free tier.
export const maxDuration = 60;
