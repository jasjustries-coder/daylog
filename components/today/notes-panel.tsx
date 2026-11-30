"use client";

import { startTransition, useOptimistic, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addNote, deleteNote, restoreNote, updateNote } from "@/app/(app)/_actions/daily";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { renderMarkdown } from "@/lib/markdown";
import type { NoteEntityType } from "@/lib/schemas/daily";
import type { Note } from "@/lib/services/journal";

/** Markdown note body, rendered by the escaping renderer in lib/markdown.ts (no raw HTML gets through). */
export function NoteBody({ body }: { body: string }) {
  return (
    <div
      className="text-sm break-words [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5"
      dangerouslySetInnerHTML={{ __html: renderMarkdown(body) }}
    />
  );
}

/** Markdown notes on a day or a task (FR-JRNL-1/3): add, edit, delete with a 5-second undo. */
export function NotesPanel({
  entityType,
  entityId,
  notes,
  idPrefix,
  autoFocus = false,
  heading = "Notes",
}: {
  entityType: NoteEntityType;
  entityId: string;
  notes: Note[];
  idPrefix: string;
  autoFocus?: boolean;
  heading?: string;
}) {
  const mine = notes.filter((n) => n.entity_type === entityType && n.entity_id === entityId);
  const [optimistic, removeOptimistic] = useOptimistic(mine, (state: Note[], id: string) =>
    state.filter((n) => n.id !== id),
  );
  const [editing, setEditing] = useState<Note | null>(null);

  function remove(note: Note) {
    startTransition(async () => {
      removeOptimistic(note.id);
      const result = await deleteNote(note.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast("Note deleted", {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              const restored = await restoreNote(note.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`${idPrefix}-notes-title`}>
      <h3 id={`${idPrefix}-notes-title`} className="font-medium">
        {heading}
      </h3>
      {optimistic.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={heading}>
          {optimistic.map((n) => (
            <li key={n.id} className="flex min-w-0 items-start gap-1 rounded-lg bg-muted/50 py-1 pl-3">
              <div className="min-w-0 flex-1 py-2">
                <NoteBody body={n.body_md} />
              </div>
              <Button variant="ghost" className="size-11" aria-label="Edit note" onClick={() => setEditing(n)}>
                <Pencil aria-hidden />
              </Button>
              <Button
                variant="ghost"
                className="size-11 text-muted-foreground hover:text-destructive"
                aria-label="Delete note"
                onClick={() => remove(n)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <NoteComposer
        key={editing?.id ?? "new"}
        note={editing}
        entityType={entityType}
        entityId={entityId}
        idPrefix={idPrefix}
        autoFocus={autoFocus || !!editing}
        onDone={() => setEditing(null)}
      />
    </section>
  );
}

function NoteComposer({
  note,
  entityType,
  entityId,
  idPrefix,
  autoFocus,
  onDone,
}: {
  note: Note | null;
  entityType: NoteEntityType;
  entityId: string;
  idPrefix: string;
  autoFocus: boolean;
  onDone: () => void;
}) {
  const [body, setBody] = useState(note?.body_md ?? "");
  const [pending, setPending] = useState(false);
  const fieldId = `${idPrefix}-note-body`;

  async function submit() {
    if (!body.trim()) {
      toast.error("Write something first");
      return;
    }
    setPending(true);
    try {
      const result = note
        ? await updateNote(note.id, { body_md: body })
        : await addNote({ entity_type: entityType, entity_id: entityId, body_md: body });
      if (result.ok) {
        toast.success(note ? "Note saved" : "Note added");
        setBody("");
        onDone();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor={fieldId}>{note ? "Edit note" : "New note"}</Label>
      <Textarea
        id={fieldId}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        autoFocus={autoFocus}
        rows={3}
        maxLength={20000}
        placeholder="Markdown works: **bold**, *italic*, - lists, [links](https://…)"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" className="h-11 flex-1" disabled={pending}>
          {note ? "Save note" : "Add note"}
        </Button>
        {note && (
          <Button type="button" variant="ghost" className="h-11" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
