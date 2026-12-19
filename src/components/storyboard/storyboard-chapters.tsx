"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { aboutLength, count, type Part, PARTS } from "@convex/lib/storyboard";
import { useMutation } from "convex/react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { errorMessage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import type { Board, Chapter } from "./types";

const TALLY_LABEL: Record<Part, string> = {
  you: "Takes from you",
  graphic: "Graphics",
  recording: "Page recordings",
  screen: "Your screen",
};

/** How far along each kind of part is, across the whole video. */
export function Tallies({ board }: { board: Board }) {
  const shown = PARTS.filter(({ part }) => board.totals[part].all > 0);
  return (
    <ul className="flex flex-col gap-3 px-2" aria-label="Progress">
      {shown.map(({ part }) => {
        const { done, all } = board.totals[part];
        return (
          <li key={part} className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">{TALLY_LABEL[part]}</span>
              <span className="font-medium tabular-nums">
                {done} of {all}
              </span>
            </span>
            <Progress value={all === 0 ? 0 : (done / all) * 100} aria-label={TALLY_LABEL[part]} />
          </li>
        );
      })}
    </ul>
  );
}

export function ChapterList({
  board,
  selected,
  onSelect,
}: {
  board: Board;
  selected: Id<"storyboardChapters">;
  onSelect: (id: Id<"storyboardChapters">) => void;
}) {
  const add = useMutation(api.storyboards.storyboards.addChapter);

  async function onAdd() {
    try {
      onSelect(await add({ storyboardId: board._id }));
    } catch (caught) {
      toast.error(errorMessage(caught, "The chapter could not be added."));
    }
  }

  return (
    <nav aria-label="Chapters" className="flex flex-col gap-1">
      <h2 className="px-2 pb-1 text-sm font-semibold">Chapters</h2>
      <ol className="flex flex-col gap-0.5">
        {board.chapters.map((chapter, index) => (
          <li key={chapter._id}>
            <button
              type="button"
              aria-current={chapter._id === selected ? "true" : undefined}
              onClick={() => onSelect(chapter._id)}
              className={cn(
                "focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-3",
                chapter._id === selected ? "row-selected font-medium" : "hover:bg-muted",
              )}
            >
              <span className="text-muted-foreground w-5 shrink-0 text-right font-mono text-xs tabular-nums">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{chapter.title}</span>
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  chapter.ready ? "bg-emerald-500" : "bg-zinc-300",
                )}
                role="img"
                aria-label={chapter.ready ? "Everything in" : "Still missing files"}
              />
            </button>
          </li>
        ))}
      </ol>
      <Button size="sm" variant="ghost" className="justify-start" onClick={() => void onAdd()}>
        <Plus />
        Add chapter
      </Button>
    </nav>
  );
}

export function ChapterHeader({
  chapter,
  index,
  total,
  canRemove,
}: {
  chapter: Chapter;
  index: number;
  total: number;
  canRemove: boolean;
}) {
  const rename = useMutation(api.storyboards.storyboards.renameChapter);
  const move = useMutation(api.storyboards.storyboards.moveChapter);
  const remove = useMutation(api.storyboards.storyboards.removeChapter);
  const [title, setTitle] = useState(chapter.title);
  const [confirming, setConfirming] = useState(false);

  async function save() {
    const next = title.trim();
    if (!next || next === chapter.title) return setTitle(chapter.title);
    try {
      await rename({ chapterId: chapter._id, title: next });
    } catch (caught) {
      setTitle(chapter.title);
      toast.error(errorMessage(caught, "The chapter could not be renamed."));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground font-mono text-sm tabular-nums">{index + 1}.</span>
      <Input
        aria-label="Chapter name"
        value={title}
        maxLength={120}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setTitle(chapter.title);
        }}
        className="h-8 min-w-0 flex-1 border-transparent px-1.5 text-base font-semibold shadow-none hover:border-input md:text-base"
      />
      <span className="text-muted-foreground text-sm">
        {count(chapter.takes.length, "take")} · {aboutLength(chapter.seconds)}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Move chapter up"
        disabled={index === 0}
        onClick={() => void move({ chapterId: chapter._id, direction: "up" })}
      >
        <ArrowUp />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Move chapter down"
        disabled={index === total - 1}
        onClick={() => void move({ chapterId: chapter._id, direction: "down" })}
      >
        <ArrowDown />
      </Button>
      {canRemove &&
        (confirming ? (
          <span className="flex items-center gap-1 text-sm">
            Delete it and its takes?
            <Button
              size="sm"
              variant="destructive"
              onClick={() => void remove({ chapterId: chapter._id })}
            >
              Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          </span>
        ) : (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Delete chapter"
            onClick={() => setConfirming(true)}
          >
            <Trash2 />
          </Button>
        ))}
    </div>
  );
}

export function AddTake({ chapterId }: { chapterId: Id<"storyboardChapters"> }) {
  const add = useMutation(api.storyboards.storyboards.addTake);
  const [line, setLine] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!line.trim() || pending) return;
    setPending(true);
    try {
      await add({ chapterId, line });
      setLine("");
    } catch (caught) {
      toast.error(errorMessage(caught, "The take could not be added."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="flex gap-2">
      <Input
        aria-label="New take's line"
        placeholder="Add a take: type its line"
        value={line}
        onChange={(event) => setLine(event.target.value)}
      />
      <Button type="submit" variant="outline" disabled={pending || !line.trim()}>
        <Plus />
        Add take
      </Button>
    </form>
  );
}
