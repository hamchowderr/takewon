"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type Aspect, ASPECTS, count } from "@convex/lib/storyboard";
import { useMutation, useQuery } from "convex/react";
import { RotateCcw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PickList } from "@/components/ui/pick-list";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { useMatchTakes } from "./match-takes";
import { AddTake, ChapterHeader, ChapterList, Tallies } from "./storyboard-chapters";
import { GatherFromUpload, ScriptEditor, StartStoryboard } from "./storyboard-script";
import { SidePanel, SuggestScenes } from "./storyboard-side";
import { TakeRow } from "./take-row";
import type { Board } from "./types";

/**
 * A storyboard: chapters and progress, the chapter's takes, and the preview. With `fill`
 * the board takes the rest of the screen and each column scrolls on its own, as an editor
 * does, so the preview stays beside the takes however long the chapter is.
 */
function StoryboardBoard({
  board,
  actions,
  fill = false,
}: {
  board: Board;
  actions?: ReactNode;
  fill?: boolean;
}) {
  const setDetails = useMutation(api.storyboards.storyboards.setDetails);
  const [view, setView] = useState<"board" | "script">("board");
  const [picked, setPicked] = useState<Id<"storyboardChapters"> | null>(null);
  const [openTake, setOpenTake] = useState<string | null>(null);
  const chapterIndex = Math.max(
    0,
    board.chapters.findIndex((chapter) => chapter._id === picked),
  );
  const chapter = board.chapters[chapterIndex];
  const allTakes = board.chapters.flatMap((entry) => entry.takes);
  const matcher = useMatchTakes(board);

  async function onAspect(aspect: Aspect) {
    try {
      await setDetails({ storyboardId: board._id, aspect });
    } catch (caught) {
      toast.error(errorMessage(caught, "That could not be changed."));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-sm">
          {board.source && <span>{board.source} ·</span>}
          <span>
            {count(board.chapters.length, "chapter")} · {count(board.takeCount, "take")} ·{" "}
            {board.length} ·
          </span>
          <PickList
            aria-label="Shape"
            size="sm"
            className="text-foreground"
            value={board.aspect}
            onChange={(next) => void onAspect(next as Aspect)}
            options={ASPECTS.map((aspect) => ({ value: aspect, label: aspect }))}
          />
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <SuggestScenes board={board} />
          {matcher.button}
          {actions}
          <Segmented
            aria-label="Show"
            className="w-auto"
            value={view}
            onValueChange={setView}
            options={[
              { value: "board", label: "Storyboard" },
              { value: "script", label: "Script" },
            ]}
          />
        </div>
      </div>

      {matcher.panel}

      {view === "script" ? (
        <ScriptEditor board={board} />
      ) : (
        <div
          data-storyboard-board
          className={cn(
            "grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_20rem] 2xl:grid-cols-[15rem_minmax(0,1fr)_24rem]",
            fill &&
              "xl:h-[calc(100dvh-15.5rem)] xl:*:min-h-0 xl:*:overflow-y-auto xl:*:overscroll-contain",
          )}
        >
          <div className="flex min-w-0 flex-col gap-6">
            <ChapterList
              board={board}
              selected={chapter._id}
              onSelect={(id) => {
                setPicked(id);
                setOpenTake(null);
              }}
            />
            <Tallies board={board} />
          </div>
          <section aria-label={chapter.title} className="flex min-w-0 flex-col gap-3">
            <ChapterHeader
              key={chapter._id + chapter.title}
              chapter={chapter}
              index={chapterIndex}
              total={board.chapters.length}
              canRemove={board.chapters.length > 1}
            />
            {chapter.takes.length === 0 ? (
              <p className="text-muted-foreground rounded-xl bg-surface px-4 py-3 text-sm">
                No takes in this chapter yet. Add the first one below.
              </p>
            ) : (
              <ol className="flex flex-col gap-2" aria-label="Takes">
                {chapter.takes.map((take) => (
                  <TakeRow
                    key={take._id}
                    take={take}
                    boardId={board._id}
                    organizationId={board.organizationId}
                    open={openTake === take._id}
                    onToggle={() =>
                      setOpenTake((current) => (current === take._id ? null : take._id))
                    }
                    first={take._id === allTakes[0]?._id}
                    last={take._id === allTakes.at(-1)?._id}
                  />
                ))}
              </ol>
            )}
            <AddTake chapterId={chapter._id} />
          </section>
          <div className="lg:col-span-2 xl:col-span-1">
            <SidePanel board={board} chapter={chapter} />
          </div>
        </div>
      )}
    </div>
  );
}

/** A project's storyboard, or a place to start one. */
export function StoryboardView({
  projectId,
  organizationId,
}: {
  projectId: Id<"projects">;
  organizationId: string;
}) {
  const board = useQuery(api.storyboards.storyboards.get, { projectId });
  if (board === undefined) return <Skeleton className="h-96 rounded-xl" />;
  if (board === null) {
    return <StartStoryboard projectId={projectId} organizationId={organizationId} />;
  }
  return (
    <StoryboardBoard
      board={board}
      actions={<GatherFromUpload projectId={projectId} organizationId={organizationId} />}
    />
  );
}

/** Drafts the upload's storyboard again from its transcript, after asking. */
function DraftAgain({ libraryItemId }: { libraryItemId: Id<"libraryItems"> }) {
  const again = useMutation(api.storyboards.storyboards.draftAgain);
  const [asking, setAsking] = useState(false);
  async function go() {
    try {
      await again({ libraryItemId });
      toast.success("Drafted again from the transcript.");
    } catch (caught) {
      toast.error(errorMessage(caught, "It could not be drafted again."));
    } finally {
      setAsking(false);
    }
  }
  if (asking) {
    return (
      <span className="flex items-center gap-1 text-sm">
        <span className="text-muted-foreground">Your changes to it go.</span>
        <Button size="sm" variant="outline" onClick={() => void go()}>
          Draft again
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </span>
    );
  }
  return (
    <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
      <RotateCcw />
      Draft again
    </Button>
  );
}

/**
 * The storyboard drafted from an upload: a line for every sentence said in it, each with
 * its own clip, ready to change. While the transcript is on its way, says so.
 */
export function UploadStoryboard({
  libraryItemId,
  transcribed,
}: {
  libraryItemId: Id<"libraryItems">;
  transcribed: boolean;
}) {
  const board = useQuery(api.storyboards.storyboards.forUpload, { libraryItemId });
  if (board === undefined) return <Skeleton className="h-96 rounded-xl" />;
  if (board === null) {
    return (
      <p className="text-muted-foreground rounded-xl bg-surface px-4 py-3 text-sm">
        {transcribed
          ? "The storyboard is being drafted from what was said."
          : "The storyboard is drafted from what was said once the transcript is in."}
      </p>
    );
  }
  return (
    <StoryboardBoard board={board} actions={<DraftAgain libraryItemId={libraryItemId} />} fill />
  );
}
