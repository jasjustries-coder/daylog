"use client";

import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Result } from "@/lib/services/result";

export type LibraryActions<Row> = {
  create: (input: unknown) => Promise<Result<Row>>;
  update: (id: string, input: unknown) => Promise<Result<Row>>;
  remove: (id: string) => Promise<Result<{ id: string }>>;
  restore: (id: string) => Promise<Result<{ id: string }>>;
};

export type FormRenderProps<Row> = {
  item: Row | null;
  onSaved: () => void;
  save: (input: unknown) => Promise<Result<Row>>;
};

type Change<Row> = { type: "upsert"; item: Row } | { type: "remove"; id: string };

/**
 * Shared list + bottom-sheet editor for settings libraries. Updates feel instant (useOptimistic);
 * server actions refresh the page data. Delete is a soft delete with a 5-second Undo toast.
 */
export function LibraryEditor<Row extends { id: string }>({
  items,
  noun,
  actions,
  renderItem,
  renderForm,
  empty,
}: {
  items: Row[];
  noun: string;
  actions: LibraryActions<Row>;
  renderItem: (item: Row) => ReactNode;
  renderForm: (props: FormRenderProps<Row>) => ReactNode;
  empty: ReactNode;
}) {
  const [optimistic, applyChange] = useOptimistic(items, (state: Row[], change: Change<Row>) => {
    if (change.type === "remove") return state.filter((i) => i.id !== change.id);
    const exists = state.some((i) => i.id === change.item.id);
    return exists ? state.map((i) => (i.id === change.item.id ? change.item : i)) : [...state, change.item];
  });
  const [editing, setEditing] = useState<Row | null>(null);
  const [open, setOpen] = useState(false);

  function openEditor(item: Row | null) {
    setEditing(item);
    setOpen(true);
  }

  async function save(input: unknown): Promise<Result<Row>> {
    const result = editing ? await actions.update(editing.id, input) : await actions.create(input);
    if (result.ok) toast.success(editing ? `${noun} saved` : `${noun} added`);
    return result;
  }

  function remove(item: Row) {
    startTransition(async () => {
      applyChange({ type: "remove", id: item.id });
      const result = await actions.remove(item.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast(`${noun} deleted`, {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              applyChange({ type: "upsert", item });
              const restored = await actions.restore(item.id);
              if (!restored.ok) toast.error(restored.error);
            }),
        },
      });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Button className="h-11 self-start px-4" onClick={() => openEditor(null)}>
        <Plus aria-hidden /> Add {noun.toLowerCase()}
      </Button>
      {optimistic.length === 0 ? (
        empty
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {optimistic.map((item) => (
            <li
              key={item.id}
              className="flex min-w-0 items-center gap-2 rounded-xl bg-card p-2 pl-4 ring-1 ring-foreground/10"
            >
              <div className="min-w-0 flex-1">{renderItem(item)}</div>
              <Button
                variant="ghost"
                className="size-11"
                aria-label={`Edit ${noun.toLowerCase()}`}
                onClick={() => openEditor(item)}
              >
                <Pencil aria-hidden />
              </Button>
              <Button
                variant="ghost"
                className="size-11 text-muted-foreground hover:text-destructive"
                aria-label={`Delete ${noun.toLowerCase()}`}
                onClick={() => remove(item)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto w-full max-w-lg overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{
            bottom: "var(--keyboard-inset, 0px)",
            maxHeight: "calc(100dvh - var(--keyboard-inset, 0px) - 2rem)",
          }}
        >
          <SheetHeader className="pb-0">
            <SheetTitle>{editing ? `Edit ${noun.toLowerCase()}` : `New ${noun.toLowerCase()}`}</SheetTitle>
            <SheetDescription className="sr-only">Fill in the fields and save.</SheetDescription>
          </SheetHeader>
          <div className="px-4">{open && renderForm({ item: editing, onSaved: () => setOpen(false), save })}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** Save button + submit handling shared by every library form. */
export function useFormSubmit<Row>(save: (input: unknown) => Promise<Result<Row>>, onSaved: () => void) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit(input: unknown) {
    setPending(true);
    try {
      const result = await save(input);
      if (result.ok) {
        setErrors({});
        onSaved();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return { errors, setErrors, pending, submit };
}
