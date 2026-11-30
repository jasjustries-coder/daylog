"use client";

import { toast } from "sonner";
import type { Result } from "@/lib/services/result";

export const UNDO_MS = 5000;

/**
 * Soft delete with a 5-second Undo toast. `purge` (e.g. removing storage files) runs only once the undo window
 * has passed without an Undo; the server re-checks that the row is still deleted before purging.
 */
export async function deleteWithUndo({
  message,
  remove,
  restore,
  purge,
  onRemoved,
  onRestored,
}: {
  message: string;
  remove: () => Promise<Result<unknown>>;
  restore: () => Promise<Result<unknown>>;
  purge?: () => Promise<Result<unknown>>;
  onRemoved?: () => void;
  onRestored?: () => void;
}): Promise<boolean> {
  const result = await remove();
  if (!result.ok) {
    toast.error(result.error);
    return false;
  }
  onRemoved?.();
  let undone = false;
  toast(message, {
    duration: UNDO_MS,
    action: {
      label: "Undo",
      onClick: async () => {
        undone = true;
        const restored = await restore();
        if (!restored.ok) toast.error(restored.error);
        else onRestored?.();
      },
    },
  });
  if (purge) {
    setTimeout(() => {
      if (!undone) void purge();
    }, UNDO_MS + 1000);
  }
  return true;
}
