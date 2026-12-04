import "server-only";

import type { Tables } from "@/lib/supabase/database.types";
import { isOwnPhotoPath, PHOTO_BUCKET, photoPaths, SIGNED_URL_SECONDS } from "@/lib/photos/paths";
import { photoCaptionSchema, photoUploadSchema, recordPhotoSchema } from "@/lib/schemas/meals";
import { idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Photos (FR-FOOD-4, PRD §5 Storage). Files are uploaded from the device straight to the private bucket;
 * this records the row, signs short-lived URLs for display and removes files when a photo or meal goes.
 */
export type Photo = Tables<"photos">;
export type PhotoEntity = "meal" | "day";
export type SignedPhoto = {
  id: string;
  entityId: string;
  caption: string | null;
  thumbUrl: string | null;
  url: string | null;
  width: number | null;
  height: number | null;
};

async function entityExists(ctx: ServiceContext, entityType: PhotoEntity, entityId: string): Promise<boolean> {
  const { data, error } = await ctx.db
    .from(entityType === "meal" ? "meals" : "days")
    .select("id")
    .eq("id", entityId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new ServiceError(`Could not check the ${entityType}`, error.code);
  return !!data;
}

async function removeFiles(ctx: ServiceContext, paths: (string | null)[]): Promise<void> {
  const own = paths.filter((p): p is string => !!p && isOwnPhotoPath(p, ctx.userId));
  if (own.length === 0) return;
  const { error } = await ctx.db.storage.from(PHOTO_BUCKET).remove(own);
  if (error) throw new ServiceError("Could not delete the photo files");
}

/**
 * Records an uploaded photo. Idempotent on the client-chosen id, so a retried upload never duplicates.
 * If the meal was deleted while the photo waited in the queue, the files are removed instead.
 */
export async function recordPhoto(
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: string; discarded: boolean }>> {
  const parsed = recordPhotoSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const p = parsed.data;
  if (!isOwnPhotoPath(p.storage_path, ctx.userId) || !isOwnPhotoPath(p.thumb_path, ctx.userId)) {
    return fail("That photo path is not allowed.");
  }
  if (!(await entityExists(ctx, p.entity_type, p.entity_id))) {
    await removeFiles(ctx, [p.storage_path, p.thumb_path]);
    return ok({ id: p.id, discarded: true });
  }
  const { error } = await ctx.db.from("photos").insert({ ...p, user_id: ctx.userId });
  if (error && error.code !== "23505") return dbFail(error, "Could not save the photo.");
  return ok({ id: p.id, discarded: false });
}

export type PhotoUpload = {
  photo_id: string;
  storage_path: string;
  upload_url: string;
  method: "PUT";
  content_type: string;
  expires_in_seconds: number;
};

/** Supabase signed upload URLs are valid for two hours; the photo row only shows once the file exists. */
const SIGNED_UPLOAD_SECONDS = 2 * 60 * 60;

/**
 * Upload slot for an agent (FR-AGT-7): picks `{user_id}/{yyyy}/{mm}/{uuid}.webp`, signs a one-off upload URL and
 * registers the photo row straight away (no thumbnail; the UI falls back to the full image). The caller PUTs the
 * file bytes to `upload_url`. Until it does, the meal simply shows no picture.
 */
export async function createPhotoUpload(ctx: ServiceContext, input: unknown): Promise<Result<PhotoUpload>> {
  const parsed = photoUploadSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { entity_type, entity_id, content_type } = parsed.data;
  if (!(await entityExists(ctx, entity_type, entity_id))) return fail("That meal no longer exists.");
  const id = crypto.randomUUID();
  const takenAt = new Date();
  const { storagePath } = photoPaths({ userId: ctx.userId, id, takenAt, mime: content_type });
  const signed = await ctx.db.storage.from(PHOTO_BUCKET).createSignedUploadUrl(storagePath);
  if (signed.error || !signed.data) return fail("Could not create an upload URL.");
  const { error } = await ctx.db.from("photos").insert({
    id,
    user_id: ctx.userId,
    entity_type,
    entity_id,
    storage_path: storagePath,
    thumb_path: null,
    taken_at: takenAt.toISOString(),
  });
  if (error) return dbFail(error, "Could not register the photo.");
  return ok({
    photo_id: id,
    storage_path: storagePath,
    upload_url: signed.data.signedUrl,
    method: "PUT",
    content_type,
    expires_in_seconds: SIGNED_UPLOAD_SECONDS,
  });
}

/** Live photos of some entities, oldest first. */
export async function listPhotos(ctx: ServiceContext, entityType: PhotoEntity, entityIds: string[]): Promise<Photo[]> {
  if (entityIds.length === 0) return [];
  const { data, error } = await ctx.db
    .from("photos")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("entity_type", entityType)
    .in("entity_id", entityIds)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new ServiceError("Could not load photos", error.code);
  return data ?? [];
}

/** Signed URLs (1 hour) for the given paths; a path that cannot be signed maps to nothing. */
export async function signPaths(ctx: ServiceContext, paths: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const { data, error } = await ctx.db.storage.from(PHOTO_BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS);
  if (error) return map;
  for (const row of data ?? []) if (row.path && row.signedUrl && !row.error) map.set(row.path, row.signedUrl);
  return map;
}

/** Photos with signed thumbnail (and optionally full-size) URLs. */
export async function signPhotos(ctx: ServiceContext, photos: Photo[], full = false): Promise<SignedPhoto[]> {
  const urls = await signPaths(ctx, [
    ...photos.map((p) => p.thumb_path ?? p.storage_path),
    ...(full ? photos.map((p) => p.storage_path) : []),
  ]);
  return photos.map((p) => ({
    id: p.id,
    entityId: p.entity_id,
    caption: p.caption,
    thumbUrl: urls.get(p.thumb_path ?? p.storage_path) ?? null,
    url: full ? (urls.get(p.storage_path) ?? null) : null,
    width: p.width,
    height: p.height,
  }));
}

async function setPhotoDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown photo");
  const { data, error } = await ctx.db
    .from("photos")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That photo no longer exists.");
  return ok({ id: parsed.data });
}

/** Sets or clears a photo's caption (day photos, FR-GYM-9). */
export async function setPhotoCaption(
  ctx: ServiceContext,
  id: unknown,
  caption: unknown,
): Promise<Result<{ id: string; caption: string | null }>> {
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return fail("Unknown photo");
  const parsed = photoCaptionSchema.safeParse(caption);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("photos")
    .update({ caption: parsed.data })
    .eq("id", parsedId.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("id, caption")
    .maybeSingle();
  if (error) return dbFail(error, "Could not save the caption.");
  if (!data) return fail("That photo no longer exists.");
  return ok(data);
}

export const softDeletePhoto = (ctx: ServiceContext, id: unknown) => setPhotoDeleted(ctx, id, true);
export const restorePhoto = (ctx: ServiceContext, id: unknown) => setPhotoDeleted(ctx, id, false);

/** After the undo window: removes the files and the row of a photo that is still soft-deleted. */
export async function purgePhoto(ctx: ServiceContext, id: unknown): Promise<Result<null>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("Unknown photo");
  const { data, error } = await ctx.db
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("id", parsed.data)
    .eq("user_id", ctx.userId)
    .not("deleted_at", "is", null)
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return ok(null); // Restored, or already gone.
  return purgeRows(ctx, [data]);
}

/** Removes the files and rows of every photo of an entity (a meal deleted past its undo window). */
export async function purgeEntityPhotos(
  ctx: ServiceContext,
  entityType: PhotoEntity,
  entityId: string,
): Promise<Result<null>> {
  const { data, error } = await ctx.db
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("user_id", ctx.userId)
    .eq("entity_type", entityType)
    .eq("entity_id", entityId);
  if (error) return dbFail(error);
  return purgeRows(ctx, data ?? []);
}

async function purgeRows(
  ctx: ServiceContext,
  rows: { id: string; storage_path: string; thumb_path: string | null }[],
): Promise<Result<null>> {
  if (rows.length === 0) return ok(null);
  try {
    await removeFiles(
      ctx,
      rows.flatMap((r) => [r.storage_path, r.thumb_path]),
    );
  } catch {
    return fail("Could not delete the photo files.");
  }
  const { error } = await ctx.db
    .from("photos")
    .delete()
    .eq("user_id", ctx.userId)
    .in(
      "id",
      rows.map((r) => r.id),
    );
  if (error) return dbFail(error);
  return ok(null);
}

/** Undo window plus slack: anything deleted longer ago than this is past its Undo. */
const SWEEP_AFTER_MS = 30_000;

/**
 * Catches purges the client timer missed (app closed or reloaded inside the undo window): removes the files
 * of photos deleted on their own and of photos whose meal was deleted, once past the undo window.
 */
export async function sweepDeletedPhotos(ctx: ServiceContext): Promise<Result<{ purged: number }>> {
  const cutoff = new Date(Date.now() - SWEEP_AFTER_MS).toISOString();
  const deletedPhotos = await ctx.db
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("user_id", ctx.userId)
    .not("deleted_at", "is", null)
    .lt("deleted_at", cutoff)
    .limit(100);
  if (deletedPhotos.error) return dbFail(deletedPhotos.error);
  const deletedMeals = await ctx.db
    .from("meals")
    .select("id")
    .eq("user_id", ctx.userId)
    .not("deleted_at", "is", null)
    .lt("deleted_at", cutoff)
    .order("deleted_at", { ascending: false })
    .limit(100);
  if (deletedMeals.error) return dbFail(deletedMeals.error);
  let mealPhotos: { id: string; storage_path: string; thumb_path: string | null }[] = [];
  if (deletedMeals.data.length > 0) {
    const { data, error } = await ctx.db
      .from("photos")
      .select("id, storage_path, thumb_path")
      .eq("user_id", ctx.userId)
      .eq("entity_type", "meal")
      .in(
        "entity_id",
        deletedMeals.data.map((m) => m.id),
      );
    if (error) return dbFail(error);
    mealPhotos = data ?? [];
  }
  const rows = [...new Map([...deletedPhotos.data, ...mealPhotos].map((r) => [r.id, r])).values()];
  const result = await purgeRows(ctx, rows);
  return result.ok ? ok({ purged: rows.length }) : result;
}
