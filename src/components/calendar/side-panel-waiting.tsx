"use client";

import { api } from "@convex/_generated/api";
import type { DeliverableKind, DeliverableStatus } from "@convex/lib/packages";
import { useMutation } from "convex/react";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { KindIcon, StatusIcon } from "@/components/projects/slot-status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

import { type Dragged, type Due, PlatformMark, type Post, type Waiting } from "./entries";
import { attempt, type Panel } from "./side-panel-parts";

/** A post waiting in the side list, ready to drag onto a day. */
function WaitingPost({
  post,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  post: Post;
  onOpen: () => void;
  onDragStart: (dragged: Dragged) => void;
  onDragEnd: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        draggable
        onDragStart={(event) => {
          onDragStart({ type: "post", id: post._id, at: null });
          event.dataTransfer?.setData("text/plain", post._id);
        }}
        onDragEnd={onDragEnd}
        onClick={onOpen}
        className="bg-background focus-visible:ring-ring/50 flex w-full cursor-grab items-center gap-2 rounded-lg p-2 text-left text-sm shadow-xs outline-none transition-shadow hover:shadow-sm focus-visible:ring-3 active:cursor-grabbing"
      >
        <PlatformMark platform={post.platform} className="size-4" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{post.title}</span>
          {(post.file || post.client) && (
            <span className="text-muted-foreground truncate text-xs">
              {[post.file?.shortId, post.client?.name].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function WaitingDeliverable({
  due,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  due: Due;
  onOpen: () => void;
  onDragStart: (dragged: Dragged) => void;
  onDragEnd: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        draggable
        onDragStart={(event) => {
          onDragStart({ type: "due", id: due._id, at: null });
          event.dataTransfer?.setData("text/plain", due._id);
        }}
        onDragEnd={onDragEnd}
        onClick={onOpen}
        className="bg-background focus-visible:ring-ring/50 flex w-full cursor-grab items-center gap-2 rounded-lg p-2 text-left text-sm shadow-xs outline-none transition-shadow hover:shadow-sm focus-visible:ring-3 active:cursor-grabbing"
      >
        <KindIcon kind={due.kind as DeliverableKind} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{due.label}</span>
          <span className="text-muted-foreground truncate text-xs">{due.project.name}</span>
        </span>
        <StatusIcon status={due.status as DeliverableStatus} />
      </button>
    </li>
  );
}

function Group({
  title,
  count,
  children,
  action,
}: {
  title: string;
  count: number;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-muted-foreground flex-1 text-xs font-medium">
          {title} <span className="tabular-nums">{count}</span>
        </h3>
        {action}
      </div>
      <ul className="flex flex-col gap-1.5">{children}</ul>
    </section>
  );
}

/**
 * The side list, like Vidflow's: posts with no time (the queue first) and project slots
 * with no due date. Drag one onto a day; drag something from the calendar here to take
 * its time off again.
 */
export function WaitingList({
  waiting,
  hasSlots,
  setPanel,
  onDragStart,
  onDragEnd,
}: {
  waiting: Waiting | undefined;
  hasSlots: boolean;
  setPanel: (panel: Panel) => void;
  onDragStart: (dragged: Dragged) => void;
  onDragEnd: () => void;
}) {
  const team = useActiveTeam();
  const fill = useMutation(api.storyboards.calendar.fill);
  if (waiting === undefined) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
      </div>
    );
  }
  const queued = waiting.posts.filter((post) => post.queued);
  const loose = waiting.posts.filter((post) => !post.queued);
  const shared = { onDragStart, onDragEnd };
  return (
    <div className="flex flex-col gap-5">
      <Button
        size="sm"
        className="self-start"
        data-tour-step-id="tour-calendar-add"
        onClick={() => setPanel({ mode: "add" })}
      >
        <Plus />
        Add Post
      </Button>
      {queued.length > 0 && (
        <Group
          title="Queue"
          count={queued.length}
          action={
            hasSlots && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  void attempt(async () => {
                    const placed = await fill({ organizationId: team.id });
                    if (placed === 0) toast.info("No free slot fits what is queued.");
                  }, "The slots could not be filled.")
                }
              >
                Fill Slots
              </Button>
            )
          }
        >
          {queued.map((post) => (
            <WaitingPost
              key={post._id}
              post={post}
              onOpen={() => setPanel({ mode: "post", id: post._id })}
              {...shared}
            />
          ))}
        </Group>
      )}
      {queued.length > 0 && !hasSlots && (
        <p className="text-muted-foreground -mt-3 text-xs">
          Queued posts go to the next free time of a repeating slot for their platform. Add one
          under Repeating Slots.
        </p>
      )}
      <Group title="Posts" count={loose.length}>
        {loose.map((post) => (
          <WaitingPost
            key={post._id}
            post={post}
            onOpen={() => setPanel({ mode: "post", id: post._id })}
            {...shared}
          />
        ))}
      </Group>
      {waiting.posts.length === 0 && (
        <p className="text-muted-foreground -mt-3 text-sm">
          Nothing waiting. Add a post, or drag one off the calendar to take its time off.
        </p>
      )}
      <Group title="Project Slots" count={waiting.deliverables.length}>
        {waiting.deliverables.map((due) => (
          <WaitingDeliverable
            key={due._id}
            due={due}
            onOpen={() => setPanel({ mode: "due", id: due._id })}
            {...shared}
          />
        ))}
      </Group>
      {waiting.deliverables.length === 0 && (
        <p className="text-muted-foreground -mt-3 text-sm">
          Every project slot has a due date, or there are no projects yet.
        </p>
      )}
    </div>
  );
}
