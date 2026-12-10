"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** How long the Undo stays on screen before the comment is really deleted. */
export const UNDO_MS = 6000;

/**
 * Deleting a comment hides it at once and offers Undo for a few seconds. The
 * delete only reaches the server when that time is up, the toast is closed, or
 * the room is left, so an Undo needs nothing stored again.
 */
export function useUndoableDelete(
  remove: (id: string) => Promise<unknown>,
  onError: (error: unknown) => void,
) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const waiting = useRef(new Set<string>());
  const latest = useRef({ remove, onError });
  useEffect(() => {
    latest.current = { remove, onError };
  });

  const show = useCallback((id: string) => {
    setHidden((was) => {
      const next = new Set(was);
      next.delete(id);
      return next;
    });
  }, []);

  const commit = useCallback(
    (id: string) => {
      if (!waiting.current.delete(id)) return;
      void latest.current.remove(id).catch((error) => {
        show(id);
        latest.current.onError(error);
      });
    },
    [show],
  );

  useEffect(() => {
    const flush = () => {
      for (const id of [...waiting.current]) commit(id);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [commit]);

  const deleteComment = useCallback(
    (id: string, label = "Comment deleted") => {
      waiting.current.add(id);
      setHidden((was) => new Set(was).add(id));
      toast(label, {
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: () => {
            waiting.current.delete(id);
            show(id);
          },
        },
        onAutoClose: () => commit(id),
        onDismiss: () => commit(id),
      });
    },
    [commit, show],
  );

  return { hidden, deleteComment };
}
