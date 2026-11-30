"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Moon, NotebookPen } from "lucide-react";
import { toast } from "sonner";
import { closeDay, reopenDay } from "@/app/(app)/_actions/daily";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Close / reopen the day (FR-DAY-3). Shared by Today and Reflect. */
export function CloseDayControls({
  dayId,
  closed,
  evening,
  reflectionEmpty,
  showReflectLink = true,
}: {
  dayId: string;
  closed: boolean;
  evening: boolean;
  reflectionEmpty: boolean;
  showReflectLink?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);

  function reopen() {
    startTransition(async () => {
      const result = await reopenDay(dayId);
      if (!result.ok) toast.error(result.error);
      else toast("Day reopened");
    });
  }

  function close() {
    startTransition(async () => {
      const result = await closeDay(dayId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast(result.data.reflectionEmpty ? "Day closed. Take a minute to reflect." : "Day closed", {
        duration: 5000,
        // Plain call: this component may have unmounted after routing to /reflect.
        action: {
          label: "Undo",
          onClick: () => void reopenDay(dayId).then((r) => (r.ok ? toast("Day reopened") : toast.error(r.error))),
        },
      });
      if (result.data.reflectionEmpty) router.push("/reflect");
    });
  }

  if (closed) {
    return (
      <div className="flex flex-col items-center gap-2 text-center">
        <p className="text-sm text-muted-foreground">Day closed. Plan tomorrow when you are ready.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href="/plan" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}>
            Plan tomorrow
          </Link>
          <Button variant="ghost" className="h-11 px-4" disabled={pending} onClick={reopen}>
            Reopen day
          </Button>
        </div>
      </div>
    );
  }

  const closeButton = (
    <Button className="h-11 w-full" variant={evening ? "default" : "outline"} disabled={pending} onClick={close}>
      <Moon aria-hidden /> Close day
    </Button>
  );

  return (
    <div className="flex flex-col gap-2">
      {showReflectLink && (
        <Link href="/reflect" className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full")}>
          <NotebookPen aria-hidden /> {reflectionEmpty ? "Reflect on today" : "Edit reflection"}
        </Link>
      )}
      {evening ? (
        closeButton
      ) : (
        <>
          <Button
            variant="ghost"
            className="h-11 w-full text-muted-foreground"
            aria-expanded={menuOpen}
            aria-controls={`day-options-${dayId}`}
            onClick={() => setMenuOpen((o) => !o)}
          >
            Day options <ChevronDown className={cn("transition-transform", menuOpen && "rotate-180")} aria-hidden />
          </Button>
          {menuOpen && (
            <div id={`day-options-${dayId}`} className="flex flex-col gap-1">
              {closeButton}
              <p className="text-center text-xs text-muted-foreground">Closing early is fine; you can reopen it.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
