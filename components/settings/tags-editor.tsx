"use client";

import { useState } from "react";
import { Hash } from "lucide-react";
import { createTag, deleteTag, renameTag, restoreTag } from "@/app/(app)/_actions/journal";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { tagSchema } from "@/lib/schemas/journal";
import type { TagWithUses } from "@/lib/services/tags";
import { normalizeTagName } from "@/lib/tags";
import { Field, TextInput } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

/** Settings → Tags (FR-JRNL-4): add, rename and delete (with undo) the tags used on days, tasks and notes. */
export function TagsEditor({ items }: { items: TagWithUses[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Tag"
      actions={{ create: createTag, update: renameTag, remove: deleteTag, restore: restoreTag }}
      renderItem={(t) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">#{t.name}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {t.uses === 1 ? "1 item" : `${t.uses} items`}
          </span>
        </span>
      )}
      renderForm={(props) => <TagForm {...props} />}
      empty={
        <EmptyState
          icon={Hash}
          title="No tags yet"
          description="Add tags like #travel or #sick on Reflect or on a task, or add one here."
        />
      }
    />
  );
}

function TagForm({ item, save, onSaved }: FormRenderProps<TagWithUses>) {
  const [name, setName] = useState(item?.name ?? "");
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);
  const preview = normalizeTagName(name);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = tagSchema.safeParse({ name });
        if (!parsed.success) {
          setErrors({ name: parsed.error.issues[0]?.message ?? "Invalid name" });
          return;
        }
        void submit({ name });
      }}
    >
      <Field
        id="tag-name"
        label="Name"
        error={errors.name}
        hint={preview ? `Saved as #${preview}` : "Letters, numbers, - and _"}
      >
        <TextInput
          id="tag-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          autoCapitalize="none"
          maxLength={80}
        />
      </Field>
      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
