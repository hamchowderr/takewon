"use client";

import { type DragEvent, useState } from "react";
import { toast } from "sonner";

import { SegmentedButton, SegmentedGroup } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

import { dayAndTime } from "./dates";
import type { Dragged, Due, Post, Waiting } from "./entries";
import { AddPost, DueDetails, PostDetails } from "./side-panel-details";
import { type Client, Heading, type Panel } from "./side-panel-parts";
import { WentOutList } from "./side-panel-out";
import { RepeatingSlots } from "./side-panel-slots";
import { WaitingList } from "./side-panel-waiting";

export type { Panel } from "./side-panel-parts";

/**
 * The panel beside the calendar. It pushes the calendar aside rather than covering it, and
 * is also where dragged items go to lose their time.
 */
export function SidePanel({
  dragging,
  onUnschedule,
  ...shown
}: BodyProps & { dragging: boolean; onUnschedule: () => void }) {
  const { panel, setPanel } = shown;
  const [over, setOver] = useState(false);
  const tabs = panel.mode === "waiting" || panel.mode === "slots";

  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!dragging) return;
      event.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(false);
      onUnschedule();
    },
  };

  return (
    <aside
      aria-label="Side list"
      data-tour-step-id="tour-calendar-waiting"
      {...drop}
      className={cn(
        "flex w-full shrink-0 flex-col gap-4 self-start rounded-xl p-3 transition-colors lg:sticky lg:top-4 lg:max-h-[calc(100svh-2rem)] lg:w-72 lg:overflow-y-auto",
        over ? "bg-muted" : "bg-surface",
      )}
    >
      {tabs && dragging && (
        // Takes the place of the switch above, at its height, so nothing below moves.
        <p className="bg-background text-muted-foreground flex h-[2.125rem] items-center justify-center rounded-lg text-sm">
          Drop here to take it off the calendar
        </p>
      )}
      {tabs && !dragging && (
        <SegmentedGroup aria-label="Side list view">
          {(
            [
              ["waiting", "Not Scheduled"],
              ["slots", "Repeating Slots"],
            ] as const
          ).map(([mode, label]) => (
            <SegmentedButton
              key={mode}
              pressed={panel.mode === mode}
              data-tour-step-id={mode === "slots" ? "tour-calendar-slots" : undefined}
              onClick={() => setPanel({ mode })}
              className="flex-1 px-2"
            >
              {label}
            </SegmentedButton>
          ))}
        </SegmentedGroup>
      )}
      <PanelBody {...shown} />
    </aside>
  );
}

type BodyProps = {
  panel: Panel;
  setPanel: (panel: Panel) => void;
  waiting: Waiting | undefined;
  wentOut: Post[] | undefined;
  posts: Post[];
  dues: Due[];
  clients: Client[];
  hasSlots: boolean;
  onDragStart: (dragged: Dragged) => void;
  onDragEnd: () => void;
};

/** One post or project slot, opened from the calendar or a list, with a way back. */
function ItemPanel({
  panel,
  posts,
  dues,
  back,
}: {
  panel: Extract<Panel, { mode: "post" | "due" }>;
  posts: Post[];
  dues: Due[];
  back: () => void;
}) {
  if (panel.mode === "post") {
    const post = posts.find((entry) => entry._id === panel.id);
    return (
      <>
        <Heading onBack={back}>Post</Heading>
        {post ? (
          <PostDetails key={post._id} post={post} onClose={back} />
        ) : (
          <p className="text-muted-foreground text-sm">That post is gone.</p>
        )}
      </>
    );
  }
  const due = dues.find((entry) => entry._id === panel.id);
  return (
    <>
      <Heading onBack={back}>{due?.label ?? "Project Slot"}</Heading>
      {due ? (
        <DueDetails due={due} />
      ) : (
        <p className="text-muted-foreground text-sm">That slot is gone.</p>
      )}
    </>
  );
}

/** What the panel shows: the side list, the repeating slots, what went out, or one item. */
function PanelBody({
  panel,
  setPanel,
  waiting,
  wentOut,
  posts,
  dues,
  clients,
  hasSlots,
  onDragStart,
  onDragEnd,
}: BodyProps) {
  const back = () => setPanel({ mode: "waiting" });
  switch (panel.mode) {
    case "waiting":
      return (
        <WaitingList
          waiting={waiting}
          hasSlots={hasSlots}
          setPanel={setPanel}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
        />
      );
    case "slots":
      return <RepeatingSlots clients={clients} />;
    case "out":
      return (
        <>
          <Heading onBack={back}>What Went Out</Heading>
          <WentOutList posts={wentOut} setPanel={setPanel} />
        </>
      );
    case "add":
      return (
        <>
          <Heading onBack={back}>New Post</Heading>
          {panel.at && (
            <p className="text-muted-foreground -mt-2 text-xs">{dayAndTime(panel.at)}</p>
          )}
          <AddPost
            key={`${panel.at}-${panel.platform}`}
            start={panel}
            clients={clients}
            onDone={(ids) => {
              if (ids.length === 1) {
                setPanel({ mode: "post", id: ids[0] });
              } else {
                toast.success(`${ids.length} posts added.`);
                back();
              }
            }}
          />
        </>
      );
    default:
      return <ItemPanel panel={panel} posts={posts} dues={dues} back={back} />;
  }
}
