import Link from "next/link";
import { Timer } from "lucide-react";
import { getUserContext } from "@/lib/services/context";
import { getRunningTimer } from "@/lib/services/time-entries";
import { ElapsedClock } from "./elapsed-clock";

/**
 * Shows the one running timer on every screen (FR-TASK-3). Renders nothing when no timer runs.
 * Reads the session, so the layout renders it inside a Suspense boundary.
 */
export async function RunningTimerBar() {
  const ctx = await getUserContext();
  const timer = await getRunningTimer(ctx);
  if (!timer) return null;
  return (
    <div className="sticky top-0 z-30 border-b border-primary/20 bg-primary/10 pt-[env(safe-area-inset-top)] backdrop-blur">
      <Link
        href="/"
        className="mx-auto flex min-h-11 w-full max-w-6xl items-center gap-3 px-4 text-sm"
        aria-label="Running timer, open Today"
      >
        <Timer className="size-4 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{timer.taskTitle ?? "Untitled time"}</span>
        <ElapsedClock startedAt={timer.startedAt} className="font-mono tabular-nums text-primary" />
      </Link>
    </div>
  );
}
