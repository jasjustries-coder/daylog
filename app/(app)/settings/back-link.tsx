import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export function BackToSettings() {
  return (
    <Link
      href="/settings"
      className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start px-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft className="size-4" aria-hidden /> More
    </Link>
  );
}
