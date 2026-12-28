import { useEffect, useState } from "react";

/**
 * The address a click on this link goes to inside the app, or null when the click should
 * go ahead as it is: a new tab, a download, another site, or the page already open.
 */
export function inAppDestination(event: MouseEvent, here: URL): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement)) return null;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  const to = new URL(link.href, here);
  // Another site is a page unload, which the browser's own warning covers.
  if (to.origin !== here.origin) return null;
  if (to.pathname === here.pathname && to.search === here.search) return null;
  return `${to.pathname}${to.search}${to.hash}`;
}

/**
 * Stops unsaved changes being lost on the way out. A link inside the app is held and its
 * address kept, so the editor can ask what to do with the changes; a reload, a closed tab
 * or another site gets the browser's own "Leave site?" warning. Nothing is held once the
 * changes are saved.
 */
export function useLeaveGuard(dirty: boolean) {
  const [leavingTo, setLeavingTo] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the warning only when this is set.
      event.returnValue = "";
    };
    // On the window and while capturing, so it runs before a Next.js link navigates.
    const onClick = (event: MouseEvent) => {
      const to = inAppDestination(event, new URL(window.location.href));
      if (to === null) return;
      event.preventDefault();
      event.stopPropagation();
      setLeavingTo(to);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return { leavingTo, stay: () => setLeavingTo(null) };
}
