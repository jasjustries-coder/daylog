"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { addSuggestedItemsAction, suggestMealItemsAction } from "@/components/offline/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ReviewSuggestion } from "@/lib/photo-ai";
import type { SignedPhoto } from "@/lib/services/photos";

/** Set by camera-first meal logging so the meal screen asks for suggestions once the photo has uploaded. */
const AUTO_KEY = (mealId: string) => `daylog:suggest:${mealId}`;

export function requestAutoSuggest(mealId: string): void {
  try {
    sessionStorage.setItem(AUTO_KEY(mealId), "1");
  } catch {
    // No session storage: the button still works.
  }
}

function takeAutoSuggest(mealId: string): boolean {
  try {
    const set = sessionStorage.getItem(AUTO_KEY(mealId)) === "1";
    if (set) sessionStorage.removeItem(AUTO_KEY(mealId));
    return set;
  } catch {
    return false;
  }
}

type Row = ReviewSuggestion & { key: string; kcalText: string; proteinText: string };

function toRows(items: ReviewSuggestion[]): Row[] {
  return items.map((s, i) => ({
    ...s,
    key: `${i}-${s.name}`,
    kcalText: String(s.kcal),
    proteinText: String(s.protein_g),
  }));
}

function parseNum(text: string): number | null {
  const n = Number(text.replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
}

type State =
  { kind: "idle" } | { kind: "loading" } | { kind: "review"; rows: Row[] } | { kind: "message"; text: string };

/**
 * Photo suggestions (FR-FOOD-8): asks the server for items seen in the latest meal photo and shows them for
 * review. The owner edits or unticks rows; nothing is saved until "Add". Any failure shows a short message and
 * the usual manual buttons stay right below.
 */
export function PhotoSuggestions({ mealId, photos }: { mealId: string; photos: SignedPhoto[] }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [saving, setSaving] = useState(false);
  const latest = photos.at(-1) ?? null;
  const asked = useRef(false);

  const suggest = useCallback(async (photoId: string) => {
    setState({ kind: "loading" });
    try {
      const result = await suggestMealItemsAction(photoId);
      if (!result.ok) setState({ kind: "message", text: result.error });
      else if (result.data.items.length === 0)
        setState({ kind: "message", text: result.data.message ?? "No items found. Add them by hand." });
      else setState({ kind: "review", rows: toRows(result.data.items) });
    } catch {
      setState({ kind: "message", text: "Could not get suggestions. Add items by hand." });
    }
  }, []);

  // Camera-first: run once, as soon as the new photo is on the server.
  useEffect(() => {
    if (!latest || asked.current) return;
    const photoId = latest.id;
    const timer = setTimeout(() => {
      if (asked.current || !takeAutoSuggest(mealId)) return;
      asked.current = true;
      void suggest(photoId);
    }, 0);
    return () => clearTimeout(timer);
  }, [latest, mealId, suggest]);

  function update(key: string, patch: Partial<Row>) {
    setState((s) =>
      s.kind === "review" ? { ...s, rows: s.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) } : s,
    );
  }

  async function add(rows: Row[]) {
    const chosen = rows.filter((r) => r.selected);
    const items = [];
    for (const r of chosen) {
      const kcal = parseNum(r.kcalText);
      const protein = parseNum(r.proteinText);
      if (!r.name.trim() || kcal === null || protein === null) {
        toast.error(`Check the values of “${r.name || "an item"}”.`);
        return;
      }
      const edited = kcal !== r.kcal || protein !== r.protein_g;
      items.push({
        name: r.name.trim(),
        portion: r.portion,
        food_id: edited ? null : r.food_id,
        kcal,
        protein_g: protein,
        carbs_g: edited ? null : r.carbs_g,
        fat_g: edited ? null : r.fat_g,
      });
    }
    setSaving(true);
    try {
      const result = await addSuggestedItemsAction(mealId, items);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.data.added === 1 ? "Added 1 item" : `Added ${result.data.added} items`);
      setState({ kind: "idle" });
    } finally {
      setSaving(false);
    }
  }

  if (!latest) return null;

  return (
    <section aria-labelledby="suggest-title" className="flex flex-col gap-3" data-testid="photo-suggestions">
      <h2 id="suggest-title" className="sr-only">
        Suggestions from photo
      </h2>
      {state.kind === "idle" || state.kind === "message" ? (
        <>
          <Button variant="outline" className="h-11 gap-2" onClick={() => void suggest(latest.id)}>
            <Sparkles aria-hidden /> Suggest items from photo
          </Button>
          {state.kind === "message" && (
            <p role="status" className="text-sm text-muted-foreground">
              {state.text}
            </p>
          )}
        </>
      ) : state.kind === "loading" ? (
        <p role="status" className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Looking at the photo… you can add items by hand
          meanwhile.
        </p>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl border p-3">
          <p className="text-sm text-muted-foreground">
            Suggested from the photo. Check the amounts, untick what is wrong, then add.
          </p>
          <ul className="flex flex-col gap-2" aria-label="Suggested items">
            {state.rows.map((r) => (
              <li key={r.key} className="flex items-start gap-2" data-testid="suggestion-row">
                <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={r.selected}
                    aria-label={`Add ${r.name}`}
                    onChange={(e) => update(r.key, { selected: e.target.checked })}
                  />
                </label>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label="Item name"
                      value={r.name}
                      maxLength={80}
                      className="h-11 text-base"
                      onChange={(e) => update(r.key, { name: e.target.value, food_id: null })}
                    />
                    {r.food_id && <Badge variant="secondary">My Foods</Badge>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {[r.portion, r.confidence < 0.5 ? "unsure" : null].filter(Boolean).join(" · ") || " "}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                      kcal
                      <Input
                        inputMode="decimal"
                        value={r.kcalText}
                        className="h-11 text-base"
                        aria-label={`${r.name} kcal`}
                        onChange={(e) => update(r.key, { kcalText: e.target.value })}
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                      protein g
                      <Input
                        inputMode="decimal"
                        value={r.proteinText}
                        className="h-11 text-base"
                        aria-label={`${r.name} protein`}
                        onChange={(e) => update(r.key, { proteinText: e.target.value })}
                      />
                    </label>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" onClick={() => setState({ kind: "idle" })} disabled={saving}>
              Dismiss
            </Button>
            <Button
              className="h-11"
              disabled={saving || !state.rows.some((r) => r.selected)}
              onClick={() => void add(state.rows)}
            >
              {(() => {
                const n = state.rows.filter((r) => r.selected).length;
                return n === 1 ? "Add 1 item" : `Add ${n} items`;
              })()}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Estimates from Google Gemini; check them before adding.</p>
        </div>
      )}
    </section>
  );
}
