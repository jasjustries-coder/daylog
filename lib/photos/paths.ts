/** Storage paths and image sizing for photos (PRD §5 Storage, FR-FOOD-4). Pure. */

export const PHOTO_BUCKET = "photos";
export const FULL_MAX_EDGE = 1600;
export const THUMB_MAX_EDGE = 320;
export const FULL_QUALITY = 0.8;
export const THUMB_QUALITY = 0.75;
/** Signed URLs live for an hour (PRD §3 security). */
export const SIGNED_URL_SECONDS = 3600;

export type PhotoMime = "image/webp" | "image/jpeg";

export function extForMime(mime: string): "webp" | "jpg" {
  return mime === "image/webp" ? "webp" : "jpg";
}

/**
 * `{user_id}/{yyyy}/{mm}/{uuid}.webp` and `{uuid}_thumb.webp`, year and month of when the photo was taken (UTC).
 * JPEG is used only where the browser cannot encode WebP (older Safari).
 */
export function photoPaths(input: { userId: string; id: string; takenAt: Date; mime: string }): {
  storagePath: string;
  thumbPath: string;
} {
  const { userId, id, takenAt, mime } = input;
  if (!userId || !id) throw new RangeError("userId and id are required");
  const t = Number.isNaN(takenAt.getTime()) ? new Date(0) : takenAt;
  const yyyy = String(t.getUTCFullYear()).padStart(4, "0");
  const mm = String(t.getUTCMonth() + 1).padStart(2, "0");
  const ext = extForMime(mime);
  const dir = `${userId}/${yyyy}/${mm}`;
  return { storagePath: `${dir}/${id}.${ext}`, thumbPath: `${dir}/${id}_thumb.${ext}` };
}

/** True when a path sits in the user's own folder (first segment = user id) and has no traversal. */
export function isOwnPhotoPath(path: string, userId: string): boolean {
  if (!userId || path.includes("..") || path.startsWith("/")) return false;
  return path.split("/")[0] === userId && /^[\w-]+\/\d{4}\/\d{2}\/[\w-]+\.(webp|jpg)$/.test(path);
}

/** Scale (width, height) to fit `maxEdge` on the long side, keeping the aspect ratio; never upscales. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0) || !(maxEdge > 0)) throw new RangeError("Dimensions must be positive");
  const long = Math.max(width, height);
  if (long <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxEdge / long;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}
