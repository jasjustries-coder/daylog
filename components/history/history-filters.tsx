import Form from "next/form";
import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { describeFilters, hasAnyFilter, hasDayFilters, type HistoryFilters } from "@/lib/history-filters";
import type { Tag } from "@/lib/services/tags";
import { cn } from "@/lib/utils";

const selectClass =
  "h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

/**
 * History search and filters (FR-HIST-3/4) as a GET form: every choice lives in the URL, so results can be
 * bookmarked and the back button works. `next/form` keeps it a client-side navigation.
 */
export function HistoryFilterForm({
  filters,
  tags,
  month,
  today,
}: {
  filters: HistoryFilters;
  tags: Tag[];
  month: string;
  today: string;
}) {
  const active = describeFilters(filters);
  const tagOptions =
    filters.tag && !tags.some((t) => t.name === filters.tag) ? [...tags, { id: "x", name: filters.tag }] : tags;
  return (
    <Form action="/history" className="flex flex-col gap-3" aria-label="Search and filter history">
      <input type="hidden" name="month" value={month} />
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Search tasks, notes, reflections, meals"
            aria-label="Search history"
            maxLength={200}
            enterKeyHint="search"
            className="h-11 pl-9 text-base"
          />
        </div>
        <Button type="submit" className="h-11 px-4">
          Search
        </Button>
      </div>

      <details className="group rounded-xl border" open={hasDayFilters(filters)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal className="size-4" aria-hidden />
          Filters
          {active.length > 0 && (
            <span className="min-w-0 truncate font-normal text-muted-foreground">· {active.join(" · ")}</span>
          )}
        </summary>
        <div className="grid grid-cols-2 gap-3 p-3 pt-1 sm:grid-cols-3 lg:grid-cols-6">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Tag
            <select name="tag" defaultValue={filters.tag ?? ""} className={selectClass}>
              <option value="">Any</option>
              {tagOptions.map((t) => (
                <option key={t.name} value={t.name}>
                  #{t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Gym
            <select
              name="gym"
              defaultValue={filters.gym === null ? "" : filters.gym ? "yes" : "no"}
              className={selectClass}
            >
              <option value="">Any</option>
              <option value="yes">Went</option>
              <option value="no">Didn’t go</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Mood from
            <select name="moodMin" defaultValue={filters.moodMin ?? ""} className={selectClass}>
              <option value="">1</option>
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Mood to
            <select name="moodMax" defaultValue={filters.moodMax ?? ""} className={selectClass}>
              <option value="">5</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            From
            <Input type="date" name="from" defaultValue={filters.from ?? ""} max={today} className="h-11 text-base" />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            To
            <Input type="date" name="to" defaultValue={filters.to ?? ""} max={today} className="h-11 text-base" />
          </label>
          <div className="col-span-2 flex gap-2 sm:col-span-3 lg:col-span-6">
            <Button type="submit" variant="secondary" className="h-11 flex-1 sm:flex-none sm:px-6">
              Apply filters
            </Button>
            {hasAnyFilter(filters) && (
              <Link href={`/history?month=${month}`} className={cn(buttonVariants({ variant: "ghost" }), "h-11 px-4")}>
                Clear all
              </Link>
            )}
          </div>
        </div>
      </details>
    </Form>
  );
}
