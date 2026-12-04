import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { formatShortDateWithYear } from "@/components/today/day-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { todayFor } from "@/lib/day";
import { addMonths, formatMonth, isIsoMonth, monthOf } from "@/lib/history";
import { getUserContext } from "@/lib/services/context";
import { getPhotoMonth, type GalleryKind, type GalleryPhoto } from "@/lib/services/history";
import { getProfile } from "@/lib/services/profile";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Photos" };

const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
  drink: "Drink",
};

const KINDS: { kind: GalleryKind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "meal", label: "Meals" },
  { kind: "day", label: "Day photos" },
];

const EMPTY: Record<GalleryKind, string> = {
  all: "No photos this month",
  meal: "No meal photos this month",
  day: "No day photos this month",
};

function galleryHref(month: string, kind: GalleryKind): string {
  return `/history/photos?month=${month}${kind === "all" ? "" : `&kind=${kind}`}`;
}

/** Meal photos and photos of the day by date, one month per page (FR-HIST-5, FR-GYM-9). */
export default function PhotosPage({ searchParams }: PageProps<"/history/photos">) {
  return (
    <>
      <Link
        href="/history"
        className="-ml-2 flex min-h-11 w-fit items-center px-2 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        ← History
      </Link>
      <PageHeader title="Photos" description="Meal photos and photos of the day by date. Tap one to open it." />
      <Suspense fallback={<GallerySkeleton />}>
        <Gallery searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function photoLink(p: GalleryPhoto, date: string): { href: string; label: string; alt: string } {
  const day = formatShortDateWithYear(date);
  if (p.kind === "day") {
    return {
      href: `/day/${date}#day-photos`,
      label: p.caption ? `Open day photo on ${day}: ${p.caption}` : `Open day photo on ${day}`,
      alt: p.caption ?? "Day photo",
    };
  }
  const meal = p.mealType ? (MEAL_LABEL[p.mealType] ?? "meal") : "meal";
  return { href: `/meal/${p.mealId}`, label: `Open ${meal} on ${day}`, alt: `${meal} photo` };
}

async function Gallery({ searchParams }: { searchParams: PageProps<"/history/photos">["searchParams"] }) {
  const { month: raw, kind: rawKind } = await searchParams;
  const kind: GalleryKind = rawKind === "meal" || rawKind === "day" ? rawKind : "all";
  const ctx = await getUserContext();
  const today = todayFor(await getProfile(ctx));
  const current = monthOf(today);
  const requested = typeof raw === "string" && isIsoMonth(raw) ? raw : current;
  const month = requested > current ? current : requested;
  const gallery = await getPhotoMonth(ctx, month, kind);
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const navClass = cn(buttonVariants({ variant: "outline" }), "size-11");

  return (
    <section aria-labelledby="gallery-month" className="flex flex-col gap-4">
      <nav aria-label="Photo filter" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
        {KINDS.map((k) => (
          <Link
            key={k.kind}
            href={galleryHref(month, k.kind)}
            aria-current={k.kind === kind ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-lg px-2 text-sm font-medium text-muted-foreground",
              "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              k.kind === kind && "bg-background text-foreground shadow-sm",
            )}
          >
            {k.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center justify-between gap-2">
        <Link href={galleryHref(prev, kind)} aria-label="Previous month" className={navClass}>
          <ChevronLeft aria-hidden />
        </Link>
        <div className="min-w-0 text-center">
          <h2 id="gallery-month" className="truncate text-lg font-semibold">
            {formatMonth(month)}
          </h2>
          <p className="text-xs text-muted-foreground">{gallery.total === 1 ? "1 photo" : `${gallery.total} photos`}</p>
        </div>
        {next <= current ? (
          <Link href={galleryHref(next, kind)} aria-label="Next month" className={navClass}>
            <ChevronRight aria-hidden />
          </Link>
        ) : (
          <span
            aria-disabled="true"
            aria-label="Next month"
            role="link"
            className={cn(navClass, "pointer-events-none opacity-40")}
          >
            <ChevronRight aria-hidden />
          </span>
        )}
      </div>

      {gallery.days.length === 0 ? (
        <EmptyState
          icon={Camera}
          title={EMPTY[kind]}
          description="Snap a meal or a photo of the day from Today or quick add; photos show up here by date."
          action={{ href: "/", label: "Open Today" }}
        />
      ) : (
        <ol className="flex flex-col gap-5">
          {gallery.days.map((day) => (
            <li key={day.date} className="flex flex-col gap-2" data-gallery-date={day.date}>
              <h3>
                <Link
                  href={`/day/${day.date}`}
                  className="flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
                >
                  {formatShortDateWithYear(day.date)}
                </Link>
              </h3>
              <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
                {day.photos.map((p) => {
                  const link = photoLink(p, day.date);
                  return (
                    <li key={p.id} data-photo-kind={p.kind}>
                      <Link
                        href={link.href}
                        aria-label={link.label}
                        className="block overflow-hidden rounded-lg bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
                      >
                        {/* Signed URL from a private bucket; next/image would proxy and cache it. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={p.url}
                          alt={link.alt}
                          width={160}
                          height={160}
                          loading="lazy"
                          decoding="async"
                          className="aspect-square w-full object-cover"
                        />
                      </Link>
                      {p.caption && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{p.caption}</p>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function GallerySkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading photos">
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="mx-auto h-7 w-40" />
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="aspect-square rounded-lg" />
        ))}
      </div>
    </div>
  );
}
