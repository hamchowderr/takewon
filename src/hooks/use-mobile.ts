import * as React from "react";

const MOBILE_BREAKPOINT = 768;
/**
 * When the menu slides in over the page instead of standing beside it: any window
 * narrower than a tablet, a touch tablet held upright (an iPad Mini is 768 wide, which
 * leaves the page too little room beside a fixed menu), and a phone on its side, which is
 * wide enough for the menu but too short to show it and a page.
 */
export const MOBILE_QUERY = [
  `(max-width: ${MOBILE_BREAKPOINT - 1}px)`,
  "(pointer: coarse) and (max-width: 1023px)",
  "(pointer: coarse) and (max-height: 499px)",
].join(", ");

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}
