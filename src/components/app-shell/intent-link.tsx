"use client";

import Link from "next/link";
import { type ComponentProps, useState } from "react";

/**
 * A menu link that fetches its page ahead only once someone shows they may open it:
 * hovering it, focusing it, or touching it. A plain `Link` fetches every page in the
 * menu as soon as the menu is on screen, which on a first visit downloaded about 940 KB
 * of other pages' code after the page itself had loaded.
 *
 * This is the hover-triggered prefetch from Next's prefetching guide: `prefetch={false}`
 * until then, and the default (`null`) after.
 */
export function IntentLink({
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: ComponentProps<typeof Link>) {
  const [wanted, setWanted] = useState(false);
  return (
    <Link
      {...props}
      prefetch={wanted ? null : false}
      onMouseEnter={(event) => {
        setWanted(true);
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        setWanted(true);
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        setWanted(true);
        onTouchStart?.(event);
      }}
    />
  );
}
