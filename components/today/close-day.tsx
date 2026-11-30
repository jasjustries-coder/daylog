import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TodaySectionProps } from "./types";

/** "Close day" leads to the reflection (FR-JRNL-1); the reflect slice closes the day on save. */
export function CloseDay({ day }: TodaySectionProps) {
  if (day.status === "closed") {
    return <p className="text-center text-sm text-muted-foreground">Day closed. Plan tomorrow when you are ready.</p>;
  }
  return (
    <Link href="/reflect" className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full")}>
      Reflect and close the day
    </Link>
  );
}
