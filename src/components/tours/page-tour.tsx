"use client";

import { api } from "@convex/_generated/api";
import type { TourId } from "@convex/lib/tours";
import { useQuery } from "convex/react";
import { createContext, use, useEffect, useRef } from "react";

import { useTour } from "@/components/ui/tour";

export type { TourId };

/**
 * Where a page says which tour it has, so the bar along the top can offer it beside the
 * page's video: one place to learn a page, never a second button in the page itself.
 */
export const PageTourSlot = createContext<((tourId: TourId | null) => void) | null>(null);

/**
 * Starts a page's tour the first time someone opens the page, once what it points at has
 * loaded. A tour already showing (the dashboard's, taken from the menu) goes first, and
 * someone who has already opened a dialog (sharing, say) or a pick list is left to it: the
 * tour waits for their next visit rather than sitting on top.
 */
export function StartPageTour({ tourId, ready = true }: { tourId: TourId; ready?: boolean }) {
  const tour = useTour();
  const offer = use(PageTourSlot);
  useEffect(() => {
    offer?.(tourId);
    return () => offer?.(null);
  }, [offer, tourId]);
  const ended = useQuery(api.team.tours.ended, tour ? { tourId } : "skip");
  const handled = useRef(false);

  useEffect(() => {
    if (!ready || handled.current || ended === undefined || !tour) return;
    handled.current = true;
    if (!ended && !tour.endedHere(tourId) && tour.activeTourId === null && !dialogOpen())
      tour.start(tourId);
  }, [ready, ended, tour, tourId]);

  // A page's tour belongs to its page: leaving the page (picking a ready-made, say)
  // closes it, so it does not follow someone onto the next one.
  const latest = useRef(tour);
  useEffect(() => {
    latest.current = tour;
  }, [tour]);
  useEffect(
    () => () => {
      if (latest.current?.activeTourId === tourId) latest.current.close();
    },
    [tourId],
  );

  return null;
}

function dialogOpen() {
  return (
    document.querySelector(
      "[role='dialog'][data-state='open'], [role='alertdialog'], [role='listbox'], [role='menu']",
    ) !== null
  );
}
