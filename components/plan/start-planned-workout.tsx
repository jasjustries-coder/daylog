"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { startPlannedWorkout } from "@/components/offline/actions";
import { Button } from "@/components/ui/button";

/** Starts today's planned workout: it becomes the real workout and its logger opens (FR-PLAN-3). */
export function StartPlannedWorkout({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      className="h-11 shrink-0 px-3"
      disabled={pending}
      aria-label={`Start planned ${name}`}
      onClick={() =>
        startTransition(async () => {
          const result = await startPlannedWorkout(id);
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          router.push(`/workout/${result.data.id}`);
        })
      }
    >
      <Play aria-hidden /> Start
    </Button>
  );
}
