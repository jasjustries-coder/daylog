import "server-only";

import { tagLinkSchema, tagSchema, tagUnlinkSchema, type TagEntityType } from "@/lib/schemas/journal";
import { idSchema } from "@/lib/schemas/settings";
import type { ServiceContext } from "./context";
import { dbFail, fail, fromZodError, ok, ServiceError, type Result } from "./result";

/**
 * Tags on days, tasks and notes (FR-JRNL-4). Names are normalised (lib/tags.ts). Removing a tag from an item
 * soft-deletes the tagging; deleting a tag soft-deletes the tag (its taggings stop counting everywhere).
 */
export type Tag = { id: string; name: string };
export type TagWithUses = Tag & { uses: number };

const ENTITY_TABLE = { day: "days", task: "tasks", note: "notes" } as const;

export async function listTags(ctx: ServiceContext): Promise<Tag[]> {
  const { data, error } = await ctx.db
    .from("tags")
    .select("id, name")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("name");
  if (error) throw new ServiceError("Could not load tags", error.code);
  return data ?? [];
}

/** Tags with how many items carry each one (Settings → Tags). */
export async function listTagsWithUses(ctx: ServiceContext): Promise<TagWithUses[]> {
  const [tags, links] = await Promise.all([
    listTags(ctx),
    ctx.db.from("taggings").select("tag_id").eq("user_id", ctx.userId).is("deleted_at", null),
  ]);
  if (links.error) throw new ServiceError("Could not load tags", links.error.code);
  const uses = new Map<string, number>();
  for (const l of links.data ?? []) uses.set(l.tag_id, (uses.get(l.tag_id) ?? 0) + 1);
  return tags.map((t) => ({ ...t, uses: uses.get(t.id) ?? 0 }));
}

/** Tags per item for a set of items of one type: `{ [entityId]: Tag[] }`, names sorted. */
export async function listTagsFor(
  ctx: ServiceContext,
  entityType: TagEntityType,
  entityIds: string[],
): Promise<Record<string, Tag[]>> {
  const result: Record<string, Tag[]> = {};
  if (entityIds.length === 0) return result;
  const chunks: string[][] = [];
  for (let i = 0; i < entityIds.length; i += 100) chunks.push(entityIds.slice(i, i + 100));
  const responses = await Promise.all(
    chunks.map((ids) =>
      ctx.db
        .from("taggings")
        .select("entity_id, tags!inner(id, name, deleted_at)")
        .eq("user_id", ctx.userId)
        .eq("entity_type", entityType)
        .in("entity_id", ids)
        .is("deleted_at", null)
        .is("tags.deleted_at", null),
    ),
  );
  for (const { data, error } of responses) {
    if (error) throw new ServiceError("Could not load tags", error.code);
    for (const row of data ?? []) {
      (result[row.entity_id] ??= []).push({ id: row.tags.id, name: row.tags.name });
    }
  }
  for (const list of Object.values(result)) list.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

/** Finds a tag by normalised name, creating it (or reviving a deleted one with no old links) when missing. */
async function ensureTag(ctx: ServiceContext, name: string): Promise<Result<Tag>> {
  const existing = await ctx.db
    .from("tags")
    .select("id, name, deleted_at")
    .eq("user_id", ctx.userId)
    .eq("name", name)
    .maybeSingle();
  if (existing.error) return dbFail(existing.error, "Could not save the tag.");
  if (existing.data && existing.data.deleted_at === null) return ok({ id: existing.data.id, name });
  if (existing.data) {
    const id = existing.data.id;
    // A re-created tag starts clean: links from before its deletion stay gone.
    const cleared = await ctx.db
      .from("taggings")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", ctx.userId)
      .eq("tag_id", id)
      .is("deleted_at", null);
    if (cleared.error) return dbFail(cleared.error, "Could not save the tag.");
    const revived = await ctx.db.from("tags").update({ deleted_at: null }).eq("id", id).eq("user_id", ctx.userId);
    if (revived.error) return dbFail(revived.error, "Could not save the tag.");
    return ok({ id, name });
  }
  const created = await ctx.db.from("tags").insert({ user_id: ctx.userId, name }).select("id, name").single();
  if (created.error?.code === "23505") {
    // Created concurrently (two tabs): use that one.
    const again = await ctx.db.from("tags").select("id, name").eq("user_id", ctx.userId).eq("name", name).single();
    if (again.error) return dbFail(again.error, "Could not save the tag.");
    return ok(again.data);
  }
  if (created.error || !created.data) return dbFail(created.error, "Could not save the tag.");
  return ok(created.data);
}

/** Settings → Tags "Add tag". */
export async function createTag(ctx: ServiceContext, input: unknown): Promise<Result<TagWithUses>> {
  const parsed = tagSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const tag = await ensureTag(ctx, parsed.data.name);
  return tag.ok ? ok({ ...tag.data, uses: 0 }) : tag;
}

export async function renameTag(ctx: ServiceContext, id: unknown, input: unknown): Promise<Result<TagWithUses>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown tag");
  const parsed = tagSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { data, error } = await ctx.db
    .from("tags")
    .update({ name: parsed.data.name })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .select("id, name")
    .maybeSingle();
  if (error?.code === "23505") return fail("A tag with that name already exists.", { name: "Already exists" });
  if (error) return dbFail(error, "Could not rename the tag.");
  if (!data) return fail("That tag no longer exists.");
  const { count } = await ctx.db
    .from("taggings")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .eq("tag_id", data.id)
    .is("deleted_at", null);
  return ok({ ...data, uses: count ?? 0 });
}

async function setTagDeleted(ctx: ServiceContext, id: unknown, deleted: boolean): Promise<Result<{ id: string }>> {
  const idParsed = idSchema.safeParse(id);
  if (!idParsed.success) return fail("Unknown tag");
  const { data, error } = await ctx.db
    .from("tags")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", idParsed.data)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();
  if (error) return dbFail(error);
  if (!data) return fail("That tag no longer exists.");
  return ok({ id: data.id });
}

export const softDeleteTag = (ctx: ServiceContext, id: unknown) => setTagDeleted(ctx, id, true);
export const restoreTag = (ctx: ServiceContext, id: unknown) => setTagDeleted(ctx, id, false);

/** Adds a tag (by name, created on the fly) to a day, task or note. */
export async function addTagTo(ctx: ServiceContext, input: unknown): Promise<Result<Tag>> {
  const parsed = tagLinkSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { entityType, entityId, name } = parsed.data;
  // taggings.entity_id has no foreign key, so check the owner has the item.
  const owner = await ctx.db
    .from(ENTITY_TABLE[entityType])
    .select("id")
    .eq("id", entityId)
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (owner.error) return dbFail(owner.error);
  if (!owner.data) return fail("That item no longer exists.");

  const tag = await ensureTag(ctx, name);
  if (!tag.ok) return tag;
  const { error } = await ctx.db
    .from("taggings")
    .upsert(
      { user_id: ctx.userId, tag_id: tag.data.id, entity_type: entityType, entity_id: entityId, deleted_at: null },
      { onConflict: "tag_id,entity_type,entity_id" },
    );
  if (error) return dbFail(error, "Could not add the tag.");
  return tag;
}

export async function removeTagFrom(ctx: ServiceContext, input: unknown): Promise<Result<{ tagId: string }>> {
  const parsed = tagUnlinkSchema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const { entityType, entityId, tagId } = parsed.data;
  const { error } = await ctx.db
    .from("taggings")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", ctx.userId)
    .eq("tag_id", tagId)
    .eq("entity_type", entityType)
    .eq("entity_id", entityId)
    .is("deleted_at", null);
  if (error) return dbFail(error, "Could not remove the tag.");
  return ok({ tagId });
}
