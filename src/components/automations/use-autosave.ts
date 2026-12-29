import { useEffect, useRef } from "react";

/** How long after the last change the editor saves by itself. */
export const AUTOSAVE_AFTER_MS = 1000;

/** What the editor shows beside the name: whether its changes are kept yet. */
export type SaveStatus = "saving" | "saved" | "draft-saved" | "failed";

/** Which of the four the editor is in. */
export function saveStatus({
  dirty,
  saving,
  failed,
  hasDraft,
}: {
  dirty: boolean;
  saving: boolean;
  failed: boolean;
  hasDraft: boolean;
}): SaveStatus {
  if (failed && dirty) return "failed";
  if (dirty || saving) return "saving";
  return hasDraft ? "draft-saved" : "saved";
}

/**
 * Saves a moment after the last change. Each change starts the wait again, so dragging a
 * step or typing a name saves once, when it stops; a save under way is let finish first.
 * Leaving the editor (a link, the back arrow, the browser's Back) saves what is left.
 */
export function useAutosave({
  changeKey,
  dirty,
  saving,
  persist,
}: {
  changeKey: string;
  dirty: boolean;
  saving: boolean;
  persist: () => Promise<boolean>;
}) {
  const latest = useRef(persist);
  const dirtyNow = useRef(dirty);
  useEffect(() => {
    latest.current = persist;
    dirtyNow.current = dirty;
  });
  useEffect(() => {
    if (!dirty || saving) return;
    const timer = setTimeout(() => void latest.current(), AUTOSAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [changeKey, dirty, saving]);
  useEffect(
    () => () => {
      if (dirtyNow.current) void latest.current();
    },
    [],
  );
}
