import { useEffect } from "react";

/**
 * Asks the browser to warn ("Leave site?") before a reload, a closed tab or another site
 * while `unsaved` is true. Moves inside the app need no warning: the editor saves on the
 * way out.
 */
export function useUnloadWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the warning only when this is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);
}
