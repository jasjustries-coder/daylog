import { gunzipSync, strFromU8 } from "fflate";
import { gzipSize, NO_STORE, unauthorized } from "@/lib/data-http";
import { REPLACE_CONFIRM_WORD } from "@/lib/data-import";
import { IMPORT_MAX_BYTES } from "@/lib/free-tier";
import { getRouteUserContext } from "@/lib/services/context";
import { importData } from "@/lib/services/import";

/**
 * Settings → Data → Restore (FR-SET-4). The browser sends the export file gzipped (to fit Vercel's request
 * body limit) or plain, with `?mode=merge|replace`. Replace also needs `?confirm=RESTORE`.
 */
export async function POST(request: Request) {
  const ctx = await getRouteUserContext();
  if (!ctx) return unauthorized();

  // Same-origin only (session cookies are SameSite=Lax already; this is a second lock).
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && (!host || origin === "null" || new URL(origin).host !== host)) {
    return bad("Not allowed.", 403);
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") ?? "merge";
  if (mode === "replace" && url.searchParams.get("confirm") !== REPLACE_CONFIRM_WORD) {
    return bad(`Type ${REPLACE_CONFIRM_WORD} to replace your data.`);
  }

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > IMPORT_MAX_BYTES) return bad(TOO_BIG, 413);
  const body = new Uint8Array(await request.arrayBuffer());

  let text: string;
  const size = gzipSize(body);
  if (size === null) {
    if (body.length > IMPORT_MAX_BYTES) return bad(TOO_BIG, 413);
    text = strFromU8(body);
  } else {
    // Refuse a big file from the gzip trailer before inflating it.
    if (size > IMPORT_MAX_BYTES) return bad(TOO_BIG, 413);
    try {
      text = strFromU8(gunzipSync(body, { out: new Uint8Array(size) }));
    } catch {
      return bad("Could not read the file.");
    }
  }

  const result = await importData(ctx, text, mode);
  return Response.json(result, { status: result.ok ? 200 : 400, headers: NO_STORE });
}

const TOO_BIG = `The file is larger than ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`;

function bad(error: string, status = 400): Response {
  return Response.json({ ok: false, error }, { status, headers: NO_STORE });
}
