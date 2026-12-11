"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PickList } from "@/components/ui/pick-list";
import { SegmentedButton, SegmentedGroup } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";

import { step, type View, viewTitle } from "./dates";
import { type GridShared, MonthGrid, PhoneMonthGrid, PhoneWeekList, WeekGrid } from "./grids";

const VIEWS = [
  ["month", "Month"],
  ["week", "Week"],
] as const;

/** Today, back and forward, the month or week shown, the client and the view. */
export function CalendarToolbar({
  now,
  view,
  anchor,
  setAnchor,
  onView,
  clients,
  clientId,
  onClient,
}: {
  now: number;
  view: View;
  anchor: Date;
  setAnchor: (change: (current: Date) => Date) => void;
  onView: (view: View) => void;
  clients: { _id: string; name: string }[];
  clientId: string;
  onClient: (clientId: string) => void;
}) {
  const unit = view === "month" ? "Month" : "Week";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div data-tour-step-id="tour-calendar-move" className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setAnchor(() => new Date(now))}>
          Today
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Previous ${unit}`}
          onClick={() => setAnchor((current) => step(view, current, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Next ${unit}`}
          onClick={() => setAnchor((current) => step(view, current, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      {/* On a phone the month's name takes its own line above the buttons. */}
      <h2
        className="order-first min-w-0 flex-1 basis-full truncate text-lg font-semibold tracking-tight sm:order-none sm:basis-0"
        aria-live="polite"
      >
        {viewTitle(view, anchor)}
      </h2>
      {clients.length > 0 && (
        <PickList
          aria-label="Client"
          data-tour-step-id="tour-calendar-client"
          size="sm"
          value={clientId}
          onChange={onClient}
          options={[
            { value: "", label: "Everyone" },
            ...clients.map((entry) => ({ value: entry._id, label: entry.name })),
          ]}
        />
      )}
      <SegmentedGroup aria-label="Calendar view" data-tour-step-id="tour-calendar-views">
        {VIEWS.map(([value, label]) => (
          <SegmentedButton key={value} pressed={view === value} onClick={() => onView(value)}>
            {label}
          </SegmentedButton>
        ))}
      </SegmentedGroup>
    </div>
  );
}

/** The month or week grid, laid out for a phone or a wider screen. */
export function CalendarGrid({
  view,
  days,
  month,
  phone,
  shared,
  onMore,
}: {
  view: View;
  days: Date[];
  month: number;
  phone: boolean;
  shared: GridShared | null;
  onMore: (day: Date) => void;
}) {
  if (shared === null) return <Skeleton className="h-[36rem] rounded-xl sm:min-w-[36rem]" />;
  if (phone) {
    return view === "month" ? (
      <PhoneMonthGrid days={days} month={month} {...shared} />
    ) : (
      <PhoneWeekList days={days} {...shared} />
    );
  }
  return view === "month" ? (
    <MonthGrid days={days} month={month} onMore={onMore} {...shared} />
  ) : (
    <WeekGrid days={days} {...shared} />
  );
}
