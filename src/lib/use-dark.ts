import { useSyncExternalStore } from "react";

/** Whether the page is drawn dark: the .dark class the person's look puts on <html>. */
function isDark() {
  return document.documentElement.classList.contains("dark");
}

function watch(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function useDark(): boolean {
  return useSyncExternalStore(watch, isDark, () => false);
}
