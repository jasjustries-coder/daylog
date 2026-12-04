"use client";

import { useTransition } from "react";
import { Square } from "lucide-react";
import { toast } from "sonner";
import { stopTimer } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";

/** Stop button of the running timer bar (FR-TASK-3). */
export function StopTimerButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      className="size-11 text-primary"
      aria-label="Stop timer"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await stopTimer();
          if (!result.ok) toast.error(result.error);
          else toast("Timer stopped");
        })
      }
    >
      <Square className="fill-current" aria-hidden />
    </Button>
  );
}
