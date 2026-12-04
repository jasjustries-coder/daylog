import Link from "next/link";
import { CalendarSearch, SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { formatShortDateWithYear } from "@/components/today/day-header";
import { Badge } from "@/components/ui/badge";
import { splitHighlights } from "@/lib/history-filters";
import type { FilteredDay, SearchHit, SearchHitKind, SearchResult } from "@/lib/services/search";

const KIND_LABEL: Record<SearchHitKind, string> = {
  task: "Task",
  reflection: "Reflection",
  note: "Note",
  meal: "Meal note",
  meal_item: "Meal",
  spend: "Spend",
};

/** Snippet with search hits in <mark>; built from text runs, never from HTML. */
function Snippet({ text }: { text: string }) {
  return (
    <span className="text-sm break-words">
      {splitHighlights(text).map((part, i) =>
        part.hit ? (
          <mark key={i} className="rounded-sm bg-primary/20 px-0.5 text-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </span>
  );
}

function hitHref(hit: SearchHit): string {
  return (hit.kind === "meal" || hit.kind === "meal_item") && hit.mealId ? `/meal/${hit.mealId}` : `/day/${hit.date}`;
}

/** Search results grouped by date, newest first (FR-HIST-3). */
export function SearchResults({ q, result }: { q: string; result: SearchResult }) {
  if (result.hits.length === 0) {
    return (
      <EmptyState
        icon={SearchX}
        title={`Nothing found for “${q}”`}
        description="Try fewer or different words, or clear the filters."
      />
    );
  }
  return (
    <section aria-labelledby="search-results-title" className="flex flex-col gap-4">
      <h2 id="search-results-title" className="text-sm font-medium text-muted-foreground">
        {result.truncated ? `First ${result.hits.length} results` : `${result.hits.length} results`} for “{q}”
      </h2>
      <ol className="flex flex-col gap-4">
        {result.groups.map((group) => (
          <li key={group.date} className="flex flex-col gap-2" data-result-date={group.date}>
            <h3>
              <Link
                href={`/day/${group.date}`}
                className="flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
              >
                {formatShortDateWithYear(group.date)}
              </Link>
            </h3>
            <ul className="flex flex-col gap-2">
              {group.items.map((hit) => (
                <li key={`${hit.kind}-${hit.entityId}`}>
                  <Link
                    href={hitHref(hit)}
                    className="flex min-h-11 flex-col gap-1 rounded-xl bg-card p-3 ring-1 ring-foreground/10 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <Badge variant="outline" className="self-start">
                      {KIND_LABEL[hit.kind] ?? hit.kind}
                    </Badge>
                    <Snippet text={hit.snippet} />
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Days that pass the filters when no search text is given (FR-HIST-4). */
export function FilteredDays({ days }: { days: FilteredDay[] }) {
  if (days.length === 0) {
    return (
      <EmptyState
        icon={CalendarSearch}
        title="No days match"
        description="Loosen a filter, or tag days on Reflect to filter by them."
      />
    );
  }
  const shown = days.slice(0, 60);
  return (
    <section aria-labelledby="filtered-days-title" className="flex flex-col gap-2">
      <h2 id="filtered-days-title" className="text-sm font-medium text-muted-foreground">
        {days.length === 1 ? "1 matching day" : `${days.length} matching days`}
        {days.length > shown.length ? ` · newest ${shown.length} shown` : ""}
      </h2>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {shown.map((d) => (
          <li key={d.dayId}>
            <Link
              href={`/day/${d.date}`}
              className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 ring-1 ring-foreground/10 hover:bg-muted"
            >
              <span className="truncate font-medium">{formatShortDateWithYear(d.date)}</span>
              <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                {d.mood ? `mood ${d.mood}/5 · ` : ""}
                {d.score === null ? "no score" : `score ${d.score}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
