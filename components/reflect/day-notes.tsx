"use client";

import { useSearchParams } from "next/navigation";
import { NotesPanel } from "@/components/today/notes-panel";
import type { Note } from "@/lib/services/journal";

/** Free-form Markdown notes on the day (FR-JRNL-1/3). Quick-add "Note" lands here with the composer focused. */
export function DayNotes({ dayId, notes }: { dayId: string; notes: Note[] }) {
  const focus = useSearchParams().get("add") === "note";
  return (
    <div id="notes">
      <NotesPanel
        entityType="day"
        entityId={dayId}
        notes={notes}
        idPrefix="day"
        autoFocus={focus}
        heading="Day notes"
      />
    </div>
  );
}
