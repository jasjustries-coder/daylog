import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request, Response } from "@playwright/test";

/**
 * Server actions the app runs by itself in the background (the photo queue and the deleted-photo sweep start on
 * every app load). A test waiting for "the next server action" after a click must skip these, or it can resolve
 * on one of them while its own action is still in flight.
 */
const BACKGROUND = new Set(["sweepDeletedPhotosAction", "recordPhotoAction"]);

/** Action ids of the background actions, read lazily from the e2e build's manifest (ids change every build). */
let cached: Set<string> | undefined;
function backgroundIds(): Set<string> {
  cached ??= readBackgroundIds();
  return cached;
}

function readBackgroundIds(): Set<string> {
  try {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), ".next-e2e", "server", "server-reference-manifest.json"), "utf8"),
    ) as { node?: Record<string, { exportedName?: string }> };
    return new Set(
      Object.entries(manifest.node ?? {})
        .filter(([, v]) => v.exportedName && BACKGROUND.has(v.exportedName))
        .map(([id]) => id),
    );
  } catch {
    return new Set();
  }
}

/**
 * True for a server action request started by the test: a POST with a `next-action` header that is not a
 * background action. `match`, when given, must appear in the action's serialized arguments.
 */
export function isServerActionRequest(req: Request, match?: string): boolean {
  if (req.method() !== "POST") return false;
  const id = req.headers()["next-action"];
  if (!id || backgroundIds().has(id)) return false;
  return !match || (req.postData() ?? "").includes(match);
}

/**
 * Arm BEFORE the click: resolves once the next server action request sent after this call has fully finished
 * (result plus refreshed page data). Keyed on the request, not the response: response events can arrive late
 * (WebKit), so "the next response" may still belong to an earlier action.
 */
export async function nextServerAction(page: Page, match?: string): Promise<Response | null> {
  const request = await page.waitForRequest((r) => isServerActionRequest(r, match));
  const response = await request.response();
  await response?.finished();
  return response;
}
