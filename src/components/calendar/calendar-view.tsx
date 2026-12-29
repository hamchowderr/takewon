"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useQuery } from "convex/react";
import { History } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { usePhone, useTouch } from "@/hooks/use-narrow";
import { readStored, writeStored } from "@/lib/stored";
import { useActiveTeam } from "@/lib/team-context";

import { CalendarGrid, CalendarToolbar } from "./calendar-controls";
import { useCalendarMoves } from "./calendar-moves";
import { StartCalendarTour } from "./calendar-tour";
import { dayKey, type View, visibleDays } from "./dates";
import { type Entry, entriesByDay } from "./entries";
import { type Panel, SidePanel } from "./side-panel";

const VIEW_KEY = "calendar-view";

function savedView(): View {
  try {
    return readStored(VIEW_KEY) === "week" ? "week" : "month";
  } catch {
    return "month";
  }
}

function keepView(view: View) {
  try {
    writeStored(VIEW_KEY, view);
  } catch {
    // Remembering the view is a convenience; the calendar works without it.
  }
}

/** The page's title, what it shows, and that posting is done by hand. */
function CalendarHeader({ touch, onWentOut }: { touch: boolean; onWentOut: () => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          What goes out when, what is due, and when your automations run.
          {touch ? "" : " Drag to plan."} takewon does not post for you: post each one yourself,
          then mark it posted.
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={onWentOut}>
        <History />
        What Went Out
      </Button>
    </div>
  );
}

/** Which entry the side panel has open, as the grids name it. */
function selectedKeyOf(panel: Panel) {
  if (panel.mode === "post") return `post-${panel.id}`;
  if (panel.mode === "due") return `due-${panel.id}`;
  return null;
}

/**
 * The content calendar, modeled on Vidflow's: what is planned to go out by month or week,
 * project slots due, and when scheduled automations run, with a side list of what has no
 * time yet. Drag posts and slots onto a day, between days, or back to the side list.
 */
export function CalendarView({ now: givenNow }: { now?: number } = {}) {
  const touch = useTouch();
  const team = useActiveTeam();
  const router = useRouter();
  const [now] = useState(() => givenNow ?? Date.now());
  const [view, setView] = useState<View>(savedView);
  const [anchor, setAnchor] = useState(() => new Date(now));
  const [panel, setPanel] = useState<Panel>({ mode: "waiting" });
  const [clientId, setClientId] = useState("");
  const phone = usePhone();
  const moves = useCalendarMoves();

  const { days, from, to } = useMemo(() => visibleDays(view, anchor), [view, anchor]);
  const client = clientId ? { clientId: clientId as Id<"clients"> } : {};
  const range = useQuery(api.storyboards.calendar.range, {
    organizationId: team.id,
    from: from.getTime(),
    to: to.getTime(),
    ...client,
  });
  const waiting = useQuery(api.storyboards.calendar.waiting, {
    organizationId: team.id,
    ...client,
  });
  // Kept while a post opened from it is shown, so an older posted post can still open.
  const wentOut = useQuery(
    api.storyboards.calendar.wentOut,
    panel.mode === "out" || panel.mode === "post" ? { organizationId: team.id, ...client } : "skip",
  );
  const slots = useQuery(api.storyboards.calendar.slots, { organizationId: team.id });
  const clients = useQuery(api.team.clients.list, { organizationId: team.id }) ?? [];

  // Kept from the last answer while the next range loads, so moving between months does
  // not flash empty cells.
  const [shown, setShown] = useState(range);
  if (range !== undefined && range !== shown) setShown(range);

  const byDay = useMemo(() => (shown ? entriesByDay(shown, days, now) : null), [shown, days, now]);

  function changeView(next: View) {
    setView(next);
    keepView(next);
  }

  function onOpen(entry: Entry) {
    if (entry.type === "post") setPanel({ mode: "post", id: entry.post._id });
    else if (entry.type === "due") setPanel({ mode: "due", id: entry.due._id });
    else if (entry.type === "rights") router.push(`/creators/${entry.rights.creator._id}`);
    else if (entry.type === "open")
      setPanel({ mode: "add", at: entry.at, platform: entry.platform });
    else router.push(`/automations/${entry.automationId}`);
  }

  const posts = [...(shown?.posts ?? []), ...(waiting?.posts ?? []), ...(wentOut ?? [])];
  const dues = [...(shown?.due ?? []), ...(waiting?.deliverables ?? [])];
  const shared = byDay && {
    byDay,
    selectedKey: selectedKeyOf(panel),
    today: dayKey(now),
    onOpen,
    onDragStart: moves.onDragStart,
    onDragEnd: moves.onDragEnd,
    onDrop: moves.onDrop,
  };

  return (
    <>
      <StartCalendarTour ready={byDay !== null && waiting !== undefined} />
      <CalendarHeader touch={touch} onWentOut={() => setPanel({ mode: "out" })} />
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <CalendarToolbar
            now={now}
            view={view}
            anchor={anchor}
            setAnchor={setAnchor}
            onView={changeView}
            clients={clients}
            clientId={clientId}
            onClient={setClientId}
          />
          <div data-tour-step-id="tour-calendar-grid" className="overflow-x-auto pb-1">
            <CalendarGrid
              view={view}
              days={days}
              month={anchor.getMonth()}
              phone={phone}
              shared={shared}
              onMore={(day) => {
                setAnchor(day);
                changeView("week");
              }}
            />
          </div>
        </div>
        <SidePanel
          panel={panel}
          setPanel={setPanel}
          waiting={waiting}
          wentOut={wentOut}
          posts={posts}
          dues={dues}
          clients={clients}
          hasSlots={(slots?.length ?? 0) > 0}
          dragging={moves.dragging}
          onDragStart={moves.onDragStart}
          onDragEnd={moves.onDragEnd}
          onUnschedule={moves.onUnschedule}
        />
      </div>
    </>
  );
}
