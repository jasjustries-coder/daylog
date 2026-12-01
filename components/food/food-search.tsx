"use client";

import { useState } from "react";
import { BookmarkPlus, Check, Plus, ScanBarcode, Search } from "lucide-react";
import { toast } from "sonner";
import { addFoodAction, addOffFoodAction, saveOffFoodAction, searchFoodsAction } from "@/components/offline/actions";
import { Field, TextInput } from "@/components/settings/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isBarcode, normalizeBarcode, offDisplayName } from "@/lib/openfoodfacts";
import { foodQuerySchema } from "@/lib/schemas/food-search";
import type { FoodSearchResponse, FoodSearchResult } from "@/lib/services/food-search";

const n1 = (v: number) => String(Math.round(v * 10) / 10);

type OffResult = Extract<FoodSearchResult, { source: "openfoodfacts" }>;

function resultKey(r: FoodSearchResult, i: number) {
  return r.source === "my_foods" ? `mine-${r.id}` : `off-${r.barcode ?? r.name}-${i}`;
}

/**
 * FR-FOOD-5: search My Foods and Open Food Facts by name, or look up a typed barcode. Open Food Facts results
 * can be added to the meal (one serving, or 100 g when the product has no serving data) or saved to My Foods.
 */
export function FoodSearch({ mealId, onAdded }: { mealId: string; onAdded: () => void }) {
  const [query, setQuery] = useState("");
  const [barcode, setBarcode] = useState("");
  const [error, setError] = useState<{ field: "query" | "barcode"; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [response, setResponse] = useState<FoodSearchResponse | null>(null);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  async function search(value: string, field: "query" | "barcode") {
    const q = field === "barcode" ? normalizeBarcode(value) : value;
    if (field === "barcode" && !isBarcode(q)) {
      setError({ field, message: "A barcode has 8 to 14 digits" });
      return;
    }
    const parsed = foodQuerySchema.safeParse(q);
    if (!parsed.success) {
      setError({ field, message: parsed.error.issues[0]?.message ?? "Check the search" });
      return;
    }
    setError(null);
    setPending(true);
    try {
      const result = await searchFoodsAction(parsed.data);
      if (!result.ok) {
        setError({ field, message: result.error });
        return;
      }
      setResponse(result.data);
      if (result.data.offError) toast.error(result.data.offError);
    } catch {
      toast.error("Search failed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function addMine(r: Extract<FoodSearchResult, { source: "my_foods" }>, key: string) {
    setBusy(key);
    try {
      const result = await addFoodAction(mealId, r.id, 1);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Added ${r.name}`);
      onAdded();
    } finally {
      setBusy(null);
    }
  }

  async function addOff(r: OffResult, key: string) {
    setBusy(key);
    try {
      const result = await addOffFoodAction(mealId, r);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Added ${result.data.name}`);
      onAdded();
    } finally {
      setBusy(null);
    }
  }

  async function saveOff(r: OffResult, key: string) {
    setBusy(key);
    try {
      const result = await saveOffFoodAction(r);
      if (!result.ok) return void toast.error(result.error);
      setSaved((s) => new Set([...s, key]));
      toast.success(
        result.data.existed
          ? `“${result.data.name}” is already in My Foods`
          : `Saved “${result.data.name}” to My Foods`,
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-2">
      <form
        role="search"
        aria-label="Search foods by name"
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search(query, "query");
        }}
      >
        <Field
          id="food-search-query"
          label="Name"
          error={error?.field === "query" ? error.message : undefined}
          className="min-w-0 flex-1"
        >
          <TextInput
            id="food-search-query"
            type="search"
            placeholder="e.g. oats, paneer"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={100}
          />
        </Field>
        <Button type="submit" className="mb-px size-11 shrink-0" aria-label="Search by name" disabled={pending}>
          <Search aria-hidden />
        </Button>
      </form>
      <form
        aria-label="Look up a barcode"
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search(barcode, "barcode");
        }}
      >
        <Field
          id="food-search-barcode"
          label="Barcode"
          error={error?.field === "barcode" ? error.message : undefined}
          className="min-w-0 flex-1"
        >
          <TextInput
            id="food-search-barcode"
            inputMode="numeric"
            placeholder="Digits under the barcode"
            enterKeyHint="search"
            autoComplete="off"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            maxLength={20}
          />
        </Field>
        <Button type="submit" className="mb-px size-11 shrink-0" aria-label="Look up barcode" disabled={pending}>
          <ScanBarcode aria-hidden />
        </Button>
      </form>

      {pending && (
        <p className="text-sm text-muted-foreground" role="status">
          Searching…
        </p>
      )}

      {!pending && response && (
        <section aria-label="Search results" className="flex flex-col gap-2">
          {response.results.length === 0 ? (
            <p className="py-2 text-center text-sm text-muted-foreground">
              {response.offError
                ? "Nothing in My Foods, and Open Food Facts could not be reached."
                : response.barcode
                  ? "No product with that barcode. Add it as a custom item."
                  : "No match. Try fewer words, or add a custom item."}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {response.results.map((r, i) => {
                const key = resultKey(r, i);
                const name = r.source === "openfoodfacts" ? offDisplayName(r) : r.name;
                return (
                  <li
                    key={key}
                    className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-foreground/10"
                    data-testid="food-result"
                    aria-label={name}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium">{name}</span>
                          {r.source === "my_foods" && <Badge variant="secondary">My Foods</Badge>}
                        </p>
                        <p className="truncate text-sm text-muted-foreground tabular-nums">
                          {[
                            r.source === "openfoodfacts"
                              ? r.basis === "serving"
                                ? `Per ${r.serving_desc.replace(/^1 /, "")}`
                                : "Per 100 g"
                              : r.serving_desc,
                            `P ${n1(r.protein_g)} g`,
                            r.carbs_g != null && `C ${n1(r.carbs_g)} g`,
                            r.fat_g != null && `F ${n1(r.fat_g)} g`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <p className="shrink-0 text-right tabular-nums">
                        <span className="font-semibold">{Math.round(r.kcal)}</span>
                        <span className="text-sm text-muted-foreground"> kcal</span>
                      </p>
                    </div>
                    {r.source === "my_foods" ? (
                      <Button className="h-11" disabled={busy !== null} onClick={() => void addMine(r, key)}>
                        <Plus aria-hidden /> Add to meal
                      </Button>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                        <Button className="h-11" disabled={busy !== null} onClick={() => void addOff(r, key)}>
                          <Plus aria-hidden /> Add to meal
                        </Button>
                        <Button
                          variant="outline"
                          className="h-11"
                          disabled={busy !== null || saved.has(key)}
                          onClick={() => void saveOff(r, key)}
                        >
                          {saved.has(key) ? <Check aria-hidden /> : <BookmarkPlus aria-hidden />}
                          {saved.has(key) ? "Saved" : "Save to My Foods"}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Packaged food data from Open Food Facts (open database, values may vary). Values are per serving when the
            product lists them, else per 100 g; adjust the item after adding.
          </p>
        </section>
      )}
    </div>
  );
}
