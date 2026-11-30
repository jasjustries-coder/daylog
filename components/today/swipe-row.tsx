"use client";

import { useRef, useState, type ReactNode } from "react";
import { Check, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";

const THRESHOLD = 72;
const MAX = 120;

/**
 * Swipe right = done, swipe left = skip (FR-MOB-4), with pointer events only. Vertical drags scroll the page
 * (`touch-action: pan-y`); a horizontal drag past the threshold fires the action. The row's own buttons stay
 * the visible fallback, and a click that ends a swipe is swallowed.
 */
export function SwipeRow({
  onSwipeRight,
  onSwipeLeft,
  disabled = false,
  children,
  className,
}: {
  onSwipeRight: () => void;
  onSwipeLeft?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiping = useRef(false);
  const offset = useRef(0);
  const suppressClick = useRef(false);

  function reset() {
    start.current = null;
    swiping.current = false;
    offset.current = 0;
    setDx(0);
  }

  return (
    <div className={cn("relative overflow-hidden rounded-xl", className)}>
      <div aria-hidden className="absolute inset-0 flex items-center justify-between px-4 text-sm font-medium">
        <span
          className={cn(
            "flex items-center gap-1 text-primary transition-opacity",
            dx > 8 ? "opacity-100" : "opacity-0",
          )}
        >
          <Check className="size-4" /> Done
        </span>
        <span
          className={cn(
            "flex items-center gap-1 text-muted-foreground transition-opacity",
            dx < -8 ? "opacity-100" : "opacity-0",
          )}
        >
          Skip <SkipForward className="size-4" />
        </span>
      </div>
      <div
        className={cn("relative bg-card", dx === 0 && "transition-transform duration-150")}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: "pan-y" }}
        onPointerDown={(e) => {
          if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
          start.current = { x: e.clientX, y: e.clientY };
          swiping.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const ddx = e.clientX - s.x;
          const ddy = e.clientY - s.y;
          if (!swiping.current) {
            if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.5) {
              swiping.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            } else if (Math.abs(ddy) > 10) {
              start.current = null;
              return;
            } else {
              return;
            }
          }
          const limited = Math.max(onSwipeLeft ? -MAX : 0, Math.min(MAX, ddx));
          offset.current = limited;
          setDx(limited);
        }}
        onPointerUp={() => {
          if (swiping.current) {
            // The click that follows this pointerup (if any) is part of the swipe, not a tap.
            suppressClick.current = true;
            setTimeout(() => (suppressClick.current = false), 50);
            if (offset.current >= THRESHOLD) onSwipeRight();
            else if (offset.current <= -THRESHOLD) onSwipeLeft?.();
          }
          reset();
        }}
        onPointerCancel={reset}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
