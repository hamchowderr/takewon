"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { dayKey, DEFAULT_HOUR, DUE_HOUR, landing } from "./dates";
import type { Dragged } from "./entries";
import { movePostLocally, setDueLocally } from "./optimistic";

async function run(work: () => Promise<unknown>, failure: string) {
  try {
    await work();
  } catch (caught) {
    toast.error(errorMessage(caught, failure));
  }
}

/**
 * Dragging posts and due slots on the calendar: onto a day or an hour, or back to the
 * side list. A move shows at once and is undone if it could not be saved.
 */
export function useCalendarMoves() {
  const movePost = useMutation(api.storyboards.calendar.movePost).withOptimisticUpdate(
    movePostLocally,
  );
  const setDue = useMutation(api.storyboards.calendar.setDue).withOptimisticUpdate(setDueLocally);
  const [dragging, setDragging] = useState(false);
  const dragged = useRef<Dragged | null>(null);

  /** What was being dragged, now let go. */
  function letGo() {
    const item = dragged.current;
    dragged.current = null;
    setDragging(false);
    return item;
  }

  function moveTo(item: Dragged, at: number | null) {
    if (item.type === "post") {
      void run(() => movePost({ postId: item.id, at }), "The post could not be moved.");
    } else {
      void run(
        () => setDue({ deliverableId: item.id, dueAt: at }),
        at === null ? "The due date could not be cleared." : "The due date could not be saved.",
      );
    }
  }

  function onDrop(day: Date, hour: number | null) {
    const item = letGo();
    if (!item) return;
    if (item.type === "post") {
      const at = landing(day, item.at, hour, DEFAULT_HOUR);
      if (at !== item.at) moveTo(item, at);
      return;
    }
    // A due date is a day; the week view's hour does not change it.
    const dueAt = landing(day, item.at, null, DUE_HOUR);
    if (item.at === null || dayKey(item.at) !== dayKey(dueAt)) moveTo(item, dueAt);
  }

  function onUnschedule() {
    const item = letGo();
    if (item && item.at !== null) moveTo(item, null);
  }

  return {
    dragging,
    onDragStart(item: Dragged) {
      dragged.current = item;
      setDragging(true);
    },
    onDragEnd() {
      setDragging(false);
    },
    onDrop,
    onUnschedule,
  };
}
