"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { startPlannedWorkout } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";

/**
 * Starts today's planned workout: it becomes the real workout and its logger opens (FR-PLAN-3). A second tap
 * does nothing: the button is disabled from the first tap until the workout opens (and the server returns the
 * same workout for a repeat call anyway).
 */
export function StartPlannedWorkout({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const [started, setStarted] = useState(false);
  const starting = pending || started;
  return (
    <Button
      className="h-11 shrink-0 px-3"
      disabled={starting}
      aria-label={`Start planned ${name}`}
      onClick={() => {
        if (busy.current) return;
        busy.current = true;
        setStarted(true);
        startTransition(async () => {
          const result = await startPlannedWorkout(id);
          if (!result.ok) {
            busy.current = false;
            setStarted(false);
            toast.error(result.error);
            return;
          }
          router.push(`/workout/${result.data.id}`);
        });
      }}
    >
      <Play aria-hidden /> {starting ? "Starting…" : "Start"}
    </Button>
  );
}
