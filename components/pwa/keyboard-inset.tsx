"use client";

import { useEffect } from "react";

/**
 * Publishes the on-screen keyboard height as `--keyboard-inset` (FR-MOB-5), so bottom sheets and
 * sticky action bars can sit above the keyboard. Uses the visualViewport API; 0 when unsupported.
 */
export function KeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return null;
}
