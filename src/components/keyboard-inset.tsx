"use client";

import { useEffect } from "react";

/**
 * How much of the screen the on-screen keyboard covers, as the CSS variable
 * `--keyboard-inset`, so a text box at the bottom (the agent's) can stay above it.
 * Android shrinks the page itself (`interactive-widget` in the viewport), which leaves this
 * at 0; Safari on iPhone and iPad keeps the page tall and only the visual viewport shrinks.
 */
export function KeyboardInset() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const update = () => {
      const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
      // Under 80px is the browser's own bars moving, not a keyboard.
      root.style.setProperty("--keyboard-inset", `${covered > 80 ? Math.round(covered) : 0}px`);
    };
    update();
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => {
      view.removeEventListener("resize", update);
      view.removeEventListener("scroll", update);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
  return null;
}
