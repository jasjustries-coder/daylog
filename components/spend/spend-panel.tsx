"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { IndianRupee } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { deleteWithUndo } from "@/components/food/undo";
import { deleteSpendAction, logSpendAction, restoreSpendAction, updateSpendAction } from "@/components/offline/actions";
import { FormSheet } from "@/components/today/form-sheet";
import { Section } from "@/components/today/section";
import { Button } from "@/components/ui/button";
import type { SpendRow } from "@/lib/services/spends";
import { formatRupees } from "@/lib/spend";
import { OPEN_SPEND_EVENT } from "./open-spend";
import { SpendForm, type SpendCategoryOption, type SpendDraftValues } from "./spend-form";

/** `/?log=spend` (a deep link, e.g. from another page) opens the Today card's sheet; the param is then cleared. */
export const SPEND_QUERY = { key: "log", value: "spend" } as const;

type Sheet = { mode: "add" } | { mode: "edit"; spend: SpendRow } | null;

/**
 * "Spent today" on Today (FR-SPEND-1/3): total, the day's spends, Add (also opened by quick-add) and tap a row to
 * edit or delete it (5-second Undo).
 */
export function SpendPanel({
  date,
  spends,
  categories,
  defaultCategoryId,
}: {
  date: string;
  spends: SpendRow[];
  categories: SpendCategoryOption[];
  defaultCategoryId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get(SPEND_QUERY.key) === SPEND_QUERY.value;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // Opening from the deep link: open once per request (state adjusted during render), then drop the param.
  const [handled, setHandled] = useState(false);
  if (requested !== handled) {
    setHandled(requested);
    if (requested) setSheet({ mode: "add" });
  }
  useEffect(() => {
    if (requested) router.replace(pathname, { scroll: false });
  }, [requested, router, pathname]);
  // Quick-add "Spend" on Today opens the sheet in place.
  useEffect(() => {
    const open = () => setSheet({ mode: "add" });
    window.addEventListener(OPEN_SPEND_EVENT, open);
    return () => window.removeEventListener(OPEN_SPEND_EVENT, open);
  }, []);

  const shown = spends.filter((s) => !hidden.has(s.id));
  const total = shown.reduce((t, s) => t + s.amountPaise, 0);
  const preselect =
    defaultCategoryId && categories.some((c) => c.id === defaultCategoryId)
      ? defaultCategoryId
      : (categories[0]?.id ?? null);

  async function add(values: SpendDraftValues) {
    const result = await logSpendAction(values);
    if (!result.ok) {
      toast.error(result.error);
      return { ok: false, fieldErrors: result.fieldErrors };
    }
    setSheet(null);
    const id = result.queued ? null : result.data.id;
    toast.success(`Spent ${formatRupees(values.amount_paise)}`, {
      description: result.queued ? "Saved on this device. It syncs when you're back online." : undefined,
      duration: 5000,
      action: id
        ? {
            label: "Undo",
            onClick: async () => {
              const undone = await deleteSpendAction(id);
              if (!undone.ok) toast.error(undone.error);
            },
          }
        : undefined,
    });
    return { ok: true };
  }

  async function save(spend: SpendRow, values: SpendDraftValues) {
    const result = await updateSpendAction(spend.id, values);
    if (!result.ok) {
      toast.error(result.error);
      return { ok: false, fieldErrors: result.fieldErrors };
    }
    setSheet(null);
    toast.success("Spend saved");
    return { ok: true };
  }

  function remove(spend: SpendRow) {
    setSheet(null);
    void deleteWithUndo({
      message: `Deleted ${formatRupees(spend.amountPaise)}`,
      remove: () => deleteSpendAction(spend.id),
      restore: () => restoreSpendAction(spend.id),
      onRemoved: () => setHidden((h) => new Set(h).add(spend.id)),
      onRestored: () =>
        setHidden((h) => {
          const next = new Set(h);
          next.delete(spend.id);
          return next;
        }),
    });
  }

  return (
    <Section
      title="Spent today"
      id="spend"
      action={
        <Button variant="outline" className="h-11 px-4" onClick={() => setSheet({ mode: "add" })}>
          Add<span className="sr-only"> spend</span>
        </Button>
      }
    >
      {shown.length === 0 ? (
        <EmptyState
          icon={IndianRupee}
          title="Nothing spent yet"
          description="Tap Add, type the amount and save."
          className="py-3"
        />
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-2xl font-semibold tabular-nums" data-testid="spend-total">
            {formatRupees(total)}
          </p>
          <ul className="flex flex-col" aria-label="Spends today">
            {shown.map((s) => (
              <li key={s.id}>
                <SpendRowButton spend={s} onClick={() => setSheet({ mode: "edit", spend: s })} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <FormSheet
        open={sheet !== null}
        onOpenChange={(open) => !open && setSheet(null)}
        title={sheet?.mode === "edit" ? "Edit spend" : "Log a spend"}
        description={sheet?.mode === "edit" ? undefined : "Amount in ₹, then Save."}
      >
        {sheet?.mode === "add" && (
          <SpendForm
            key="add"
            categories={categories}
            initial={{ amountPaise: null, categoryId: preselect, note: null, time: null }}
            editing={false}
            onSubmit={add}
          />
        )}
        {sheet?.mode === "edit" && (
          <SpendForm
            key={sheet.spend.id}
            categories={categories}
            initial={{
              amountPaise: sheet.spend.amountPaise,
              categoryId: sheet.spend.category?.id ?? null,
              note: sheet.spend.note,
              time: sheet.spend.time,
            }}
            editing
            date={date}
            onSubmit={(values) => save(sheet.spend, values)}
            onDelete={() => remove(sheet.spend)}
          />
        )}
      </FormSheet>
    </Section>
  );
}

function SpendRowButton({ spend, onClick }: { spend: SpendRow; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-spend-row
      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: spend.category?.color ?? "#64748b" }}
        aria-hidden
      />
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate text-sm font-medium">{spend.category?.name ?? "No category"}</span>
        {spend.note && <span className="truncate text-xs text-muted-foreground">{spend.note}</span>}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{spend.time}</span>
      <span className="min-w-16 shrink-0 text-right text-sm font-medium tabular-nums">
        {formatRupees(spend.amountPaise)}
      </span>
      <span className="sr-only">, edit</span>
    </button>
  );
}
