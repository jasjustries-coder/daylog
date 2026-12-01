"use client";

import { startTransition, useId, useOptimistic, useState } from "react";
import { Hash, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { addTag, removeTag } from "@/components/offline/actions";
import { Input } from "@/components/ui/input";
import type { TagEntityType } from "@/lib/schemas/journal";
import type { Tag } from "@/lib/services/tags";
import { normalizeTagName, suggestTags } from "@/lib/tags";
import { cn } from "@/lib/utils";

type Change = { type: "add"; tag: Tag } | { type: "remove"; name: string };

/**
 * Tag chips with an autocomplete input (FR-JRNL-4). Type a name ("#travel" or "travel"), pick a suggestion or
 * press Enter / comma to add; new tags are created on the fly. Adds and removals show instantly and roll back
 * with a toast when the save fails.
 */
export function TagInput({
  entityType,
  entityId,
  tags,
  allTags,
  label = "Tags",
}: {
  entityType: TagEntityType;
  entityId: string;
  tags: Tag[];
  allTags: Tag[];
  label?: string;
}) {
  const [applied, apply] = useOptimistic(tags, (state: Tag[], change: Change) =>
    change.type === "add"
      ? state.some((t) => t.name === change.tag.name)
        ? state
        : [...state, change.tag].sort((a, b) => a.name.localeCompare(b.name))
      : state.filter((t) => t.name !== change.name),
  );
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const listId = `${id}-list`;

  const appliedNames = applied.map((t) => t.name);
  const normalized = normalizeTagName(query);
  const suggestions = suggestTags(allTags, query, appliedNames, 6);
  const canCreate =
    normalized.length > 0 && !appliedNames.includes(normalized) && !allTags.some((t) => t.name === normalized);
  const options: { name: string; isNew: boolean }[] = [
    ...suggestions.map((t) => ({ name: t.name, isNew: false })),
    ...(canCreate ? [{ name: normalized, isNew: true }] : []),
  ];
  const showList = open && options.length > 0 && (query.length > 0 || suggestions.length > 0);

  function add(raw: string) {
    const name = normalizeTagName(raw);
    setQuery("");
    setActive(0);
    if (!name) return;
    if (appliedNames.includes(name)) return;
    startTransition(async () => {
      apply({ type: "add", tag: { id: `pending-${name}`, name } });
      const result = await addTag({ entityType, entityId, name });
      if (!result.ok) toast.error(result.error);
    });
  }

  function remove(tag: Tag) {
    startTransition(async () => {
      apply({ type: "remove", name: tag.name });
      if (tag.id.startsWith("pending-")) return;
      const result = await removeTag({ entityType, entityId, tagId: tag.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast(`Removed #${tag.name}`, {
        duration: 5000,
        action: { label: "Undo", onClick: () => add(tag.name) },
      });
    });
  }

  return (
    <div className="flex flex-col gap-2" data-tag-input={entityType}>
      <label htmlFor={`${id}-input`} className="text-sm font-medium">
        {label}
      </label>
      {applied.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {applied.map((t) => (
            <li key={t.name} className="max-w-full">
              <span className="flex h-11 max-w-full items-center rounded-full bg-secondary pl-3 text-sm text-secondary-foreground">
                <span className="truncate">#{t.name}</span>
                <button
                  type="button"
                  onClick={() => remove(t)}
                  aria-label={`Remove tag ${t.name}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Hash
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={`${id}-input`}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="none"
          enterKeyHint="done"
          className="h-11 pl-8 text-base"
          placeholder="Add a tag, e.g. travel"
          value={query}
          maxLength={80}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            const v = e.target.value;
            // A comma or trailing space finishes a tag.
            if (/[,\s]$/.test(v) && normalizeTagName(v)) {
              add(v);
              return;
            }
            setQuery(v);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && options.length) {
              e.preventDefault();
              setActive((a) => (a + 1) % options.length);
            } else if (e.key === "ArrowUp" && options.length) {
              e.preventDefault();
              setActive((a) => (a - 1 + options.length) % options.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const pick = showList && query ? options[active] : undefined;
              add(pick?.name ?? query);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Tag suggestions"
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {options.map((o, i) => (
              <li
                key={`${o.isNew ? "new" : "tag"}-${o.name}`}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                // Keep focus in the input so the list does not close before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(o.name)}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-sm",
                  i === active ? "bg-muted" : "hover:bg-muted",
                )}
              >
                {o.isNew ? <Plus className="size-4 text-muted-foreground" aria-hidden /> : null}
                <span className="truncate">{o.isNew ? `Create #${o.name}` : `#${o.name}`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Read-only tag chips (Day view). */
export function TagList({ tags, className }: { tags: Tag[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1", className)} aria-label="Tags">
      {tags.map((t) => (
        <li
          key={t.id}
          className="max-w-full truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"
        >
          #{t.name}
        </li>
      ))}
    </ul>
  );
}
