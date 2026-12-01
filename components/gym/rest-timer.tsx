"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus, Timer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REST_STEP_S, REST_STORAGE_KEY, adjustRest, formatRest, parseStoredRest, secondsLeft } from "@/lib/rest-timer";
import { cn } from "@/lib/utils";

type State =
  { phase: "idle" } | { phase: "running"; endsAt: number; duration: number } | { phase: "done"; duration: number };

/** How long "Rest over" stays up before the pill hides itself. */
const DONE_VISIBLE_MS = 20_000;

function readDuration(): number {
  try {
    return parseStoredRest(window.localStorage.getItem(REST_STORAGE_KEY));
  } catch {
    return parseStoredRest(null);
  }
}

function writeDuration(seconds: number) {
  try {
    window.localStorage.setItem(REST_STORAGE_KEY, String(seconds));
  } catch {
    // Private mode or storage disabled: the length is simply not remembered.
  }
}

type AudioContextCtor = typeof AudioContext;

/**
 * FR-GYM-6 / FR-MOB-6: rest countdown that starts after a set is logged. Ends with a vibration (Android; iOS
 * ignores it) and a short Web Audio beep. The audio context is created on the tap that logs the set, because
 * browsers only allow sound after a user gesture.
 */
export function useRestTimer() {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const audio = useRef<AudioContext | null>(null);

  const start = useCallback(() => {
    const duration = readDuration();
    try {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
      if (Ctor && !audio.current) audio.current = new Ctor();
      void audio.current?.resume();
    } catch {
      audio.current = null;
    }
    const t = Date.now();
    setNow(t);
    setState({ phase: "running", endsAt: t + duration * 1000, duration });
  }, []);

  const adjust = useCallback((delta: number) => {
    setState((s) => {
      if (s.phase !== "running") return s;
      const next = adjustRest(s, delta, Date.now());
      writeDuration(next.duration);
      return { phase: "running", ...next };
    });
    setNow(Date.now());
  }, []);

  const dismiss = useCallback(() => setState({ phase: "idle" }), []);

  // Tick while running; fire the alert once when the countdown reaches zero.
  useEffect(() => {
    if (state.phase !== "running") return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (secondsLeft(state.endsAt, t) === 0) {
        alertEnd(audio.current);
        setState({ phase: "done", duration: state.duration });
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(() => {
    if (state.phase !== "done") return;
    const id = window.setTimeout(() => setState({ phase: "idle" }), DONE_VISIBLE_MS);
    return () => window.clearTimeout(id);
  }, [state]);

  useEffect(
    () => () => {
      void audio.current?.close().catch(() => undefined);
    },
    [],
  );

  const left = state.phase === "running" ? secondsLeft(state.endsAt, now) : 0;
  return { state, left, start, adjust, dismiss };
}

function alertEnd(ctx: AudioContext | null) {
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    // Not supported (iOS): ignore silently.
  }
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime;
    for (const offset of [0, 0.25]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.2);
    }
  } catch {
    // Audio blocked: the vibration and the on-screen state still tell you.
  }
}

/** The sticky pill: countdown with −15 s / +15 s, or "Rest over". Hidden when idle. */
export function RestTimerPill({ timer }: { timer: ReturnType<typeof useRestTimer> }) {
  const { state, left, adjust, dismiss } = timer;
  if (state.phase === "idle") return null;
  const done = state.phase === "done";
  return (
    <div
      role="group"
      aria-label="Rest timer"
      className={cn(
        "flex min-h-12 items-center gap-1 self-center rounded-full py-1 pr-1 pl-4 shadow-lg ring-1 ring-foreground/10",
        done ? "bg-primary text-primary-foreground" : "bg-card",
      )}
    >
      <Timer className="size-4 shrink-0" aria-hidden />
      <span className="min-w-24 px-1 font-semibold tabular-nums" data-testid="rest-timer" role="timer">
        {done ? "Rest over" : `Rest ${formatRest(left)}`}
      </span>
      {!done && (
        <>
          <Button
            variant="ghost"
            className="size-11 rounded-full"
            aria-label={`${REST_STEP_S} seconds less rest`}
            onClick={() => adjust(-REST_STEP_S)}
          >
            <Minus aria-hidden />
          </Button>
          <Button
            variant="ghost"
            className="size-11 rounded-full"
            aria-label={`${REST_STEP_S} seconds more rest`}
            onClick={() => adjust(REST_STEP_S)}
          >
            <Plus aria-hidden />
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        className={cn("size-11 rounded-full", done && "hover:bg-primary-foreground/10")}
        aria-label="Dismiss rest timer"
        onClick={dismiss}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}
