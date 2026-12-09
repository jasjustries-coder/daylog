"use client";

import { useId, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/data-export";
import {
  previewCounts,
  REPLACE_CONFIRM_WORD,
  tableLabel,
  totalRows,
  validateImport,
  type ImportMode,
  type ImportSummary,
  type PreviewRow,
} from "@/lib/data-import";
import { IMPORT_MAX_BYTES, REQUEST_BODY_MAX_BYTES } from "@/lib/free-tier";
import { cn } from "@/lib/utils";
import { TextInput } from "./field";

type Preview = { file: File; exportedAt: string; version: number; rows: PreviewRow[] };

/** Settings → Data → Restore (FR-SET-4): choose file → preview counts → Merge or Replace → summary. */
export function ImportPanel() {
  const inputId = useId();
  const confirmId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>("merge");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  function reset() {
    setPreview(null);
    setError(null);
    setMode("merge");
    setConfirm("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function choose(file: File | undefined) {
    setSummary(null);
    setError(null);
    setPreview(null);
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) {
      setError(`That file is ${formatBytes(file.size)}; the limit is ${formatBytes(IMPORT_MAX_BYTES)}.`);
      return;
    }
    setBusy(true);
    try {
      const result = validateImport(await file.text());
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPreview({
        file,
        exportedAt: result.file.exported_at,
        version: result.file.version,
        rows: previewCounts(result.file),
      });
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const body = await gzip(preview.file);
      if (body.size > REQUEST_BODY_MAX_BYTES) {
        setError(
          `Even compressed, this file is over ${formatBytes(REQUEST_BODY_MAX_BYTES)}, too big to send in one go.`,
        );
        return;
      }
      const params = new URLSearchParams({ mode });
      if (mode === "replace") params.set("confirm", confirm.trim());
      const res = await fetch(`/api/data/import?${params}`, {
        method: "POST",
        headers: { "Content-Type": body === preview.file ? "application/json" : "application/gzip" },
        body,
      });
      const json = (await res.json().catch(() => null)) as
        { ok: true; data: ImportSummary } | { ok: false; error: string } | null;
      if (!json) setError("Could not restore the file. Try again.");
      else if (!json.ok) setError(json.error);
      else {
        setSummary(json.data);
        reset();
      }
    } catch {
      setError("Could not reach the server. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const canRestore = !!preview && !busy && (mode === "merge" || confirm.trim() === REPLACE_CONFIRM_WORD);
  const restorable = preview?.rows.filter((r) => r.restored) ?? [];
  const skippedTables = preview?.rows.filter((r) => !r.restored) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-sm font-medium">
          Export file (.json)
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="application/json,.json"
          disabled={busy}
          onChange={(e) => void choose(e.target.files?.[0])}
          className="min-h-11 w-full min-w-0 text-base file:mr-3 file:h-11 file:rounded-lg file:border-0 file:bg-muted file:px-4 file:font-medium"
        />
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      {preview && (
        <div className="flex flex-col gap-4" data-testid="import-preview">
          <p className="text-sm text-muted-foreground">
            {preview.file.name} · {formatBytes(preview.file.size)} · exported {preview.exportedAt.slice(0, 10)} · format
            v{preview.version}
          </p>
          <div>
            <h3 className="text-sm font-medium">
              In this file: {totalRows(preview.rows).toLocaleString("en-IN")} rows to restore
            </h3>
            <ul
              className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm min-[420px]:grid-cols-2"
              aria-label="Rows per table"
            >
              {restorable.map((r) => (
                <li key={r.table} className="flex justify-between gap-2">
                  <span className="truncate">{tableLabel(r.table)}</span>
                  <span className="tabular-nums">{r.rows.toLocaleString("en-IN")}</span>
                </li>
              ))}
            </ul>
            {skippedTables.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Not restored: {skippedTables.map((r) => `${tableLabel(r.table)} (${r.rows})`).join(", ")}. Agent tokens
                need re-creating; the agent log stays as history.
              </p>
            )}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">How to restore</legend>
            <ModeOption
              checked={mode === "merge"}
              onChange={() => setMode("merge")}
              title="Merge (skip existing ids)"
              description="Adds rows you don't have yet. Nothing you have now changes."
            />
            <ModeOption
              checked={mode === "replace"}
              onChange={() => setMode("replace")}
              title="Replace all my data"
              description="Moves everything you have now to deleted, then restores the file exactly, including profile settings."
            />
          </fieldset>

          {mode === "replace" && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={confirmId} className="text-sm font-medium">
                Type {REPLACE_CONFIRM_WORD} to confirm
              </label>
              <TextInput
                id={confirmId}
                value={confirm}
                autoComplete="off"
                autoCapitalize="characters"
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="h-11 px-4"
              variant={mode === "replace" ? "destructive" : "default"}
              disabled={!canRestore}
              onClick={() => void restore()}
            >
              <Upload aria-hidden /> {busy ? "Restoring…" : mode === "replace" ? "Replace and restore" : "Restore"}
            </Button>
            <Button className="h-11 px-4" variant="outline" disabled={busy} onClick={reset}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {summary && <ImportResult summary={summary} />}
    </div>
  );
}

function ModeOption(props: { checked: boolean; onChange: () => void; title: string; description: string }) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-foreground/10",
        props.checked && "bg-primary/5 ring-primary/40",
      )}
    >
      <input
        type="radio"
        name="restore-mode"
        checked={props.checked}
        onChange={props.onChange}
        className="mt-1 size-4"
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{props.title}</span>
        <span className="text-sm text-muted-foreground">{props.description}</span>
      </span>
    </label>
  );
}

function ImportResult({ summary }: { summary: ImportSummary }) {
  const rows = Object.entries(summary.tables).filter(([, t]) => t.total > 0);
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-sm" data-testid="import-result">
      <p className="flex items-center gap-2 font-medium">
        <CircleCheck className="size-4 text-primary" aria-hidden /> Restore finished
      </p>
      <p>
        Added {summary.inserted.toLocaleString("en-IN")}
        {summary.mode === "replace" ? `, updated ${summary.updated.toLocaleString("en-IN")}` : ""}, skipped{" "}
        {summary.skipped.toLocaleString("en-IN")} existing. Day scores recomputed for {summary.rescored} days.
      </p>
      {rows.length > 0 && (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1 min-[420px]:grid-cols-2" aria-label="Restored per table">
          {rows.map(([table, t]) => (
            <li key={table} className="flex justify-between gap-2">
              <span className="truncate">{tableLabel(table)}</span>
              <span className="text-muted-foreground tabular-nums">
                +{t.inserted}
                {t.updated ? ` ~${t.updated}` : ""}
                {t.skipped ? ` · ${t.skipped} skipped` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {summary.photosMissing.length > 0 && (
        <p className="text-destructive">
          {summary.photosMissing.length} photo{summary.photosMissing.length === 1 ? "" : "s"} not restored: the file is
          not in Storage.
        </p>
      )}
    </div>
  );
}

/** Gzips the file in the browser to stay under the hosting request limit; falls back to the plain file. */
async function gzip(file: File): Promise<Blob> {
  if (typeof CompressionStream === "undefined") return file;
  try {
    return await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  } catch {
    return file;
  }
}
