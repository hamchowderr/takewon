"use client";

import { api } from "@convex/_generated/api";
import { count, PARTS } from "@convex/lib/storyboard";
import { useAction, useMutation } from "convex/react";
import { Bot, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIST_ROW, LIST_ROWS } from "@/components/ui/item-list";
import { errorMessage } from "@/lib/catalog";

import { ChapterPlayer } from "./chapter-player";
import { MakeVideo } from "./make-video";
import { PartChip } from "./take-row";
import type { Board, Chapter } from "./types";

/** The videos cut from this storyboard and where each goes. */
function Cuts({ board }: { board: Board }) {
  const addCut = useMutation(api.storyboards.storyboards.addCut);
  const removeCut = useMutation(api.storyboards.storyboards.removeCut);
  const [what, setWhat] = useState("");
  const [where, setWhere] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!what.trim()) return;
    // Cleared straight away, so a next cut typed while this one saves is not wiped.
    setWhat("");
    setWhere("");
    try {
      await addCut({ storyboardId: board._id, what, where });
    } catch (caught) {
      setWhat(what);
      setWhere(where);
      toast.error(errorMessage(caught, "The cut could not be added."));
    }
  }

  async function onRemove(index: number) {
    try {
      await removeCut({ storyboardId: board._id, index });
    } catch (caught) {
      toast.error(errorMessage(caught, "The cut could not be taken off."));
    }
  }

  return (
    <section aria-label="Cuts from this storyboard" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Cuts from this storyboard</h3>
      {board.cuts.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          List the videos you will cut from it, such as a full video and short ones.
        </p>
      ) : (
        <ul className={LIST_ROWS}>
          {board.cuts.map((cut, index) => (
            <li
              key={`${cut.what}-${index}`}
              className={`${LIST_ROW} flex items-start gap-2 text-sm`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span>{cut.what}</span>
                {cut.where && <span className="text-muted-foreground text-xs">{cut.where}</span>}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Take ${cut.what} off the list`}
                onClick={() => void onRemove(index)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-1.5">
        <Input
          aria-label="Cut"
          placeholder="A cut, such as Short lessons"
          value={what}
          onChange={(event) => setWhat(event.target.value)}
        />
        <div className="flex gap-2">
          <Input
            aria-label="Where it goes"
            placeholder="Where, such as YouTube · 16:9"
            value={where}
            onChange={(event) => setWhere(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!what.trim()}>
            Add
          </Button>
        </div>
      </form>
    </section>
  );
}

/** The selected chapter's preview, what goes into it, and the cuts made from the storyboard. */
export function SidePanel({ board, chapter }: { board: Board; chapter: Chapter }) {
  const needs = PARTS.filter(({ part }) => chapter.needs[part] > 0);
  return (
    <aside aria-label="Preview" className="flex flex-col gap-6 lg:sticky lg:top-4">
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Preview</h3>
        <ChapterPlayer key={chapter._id} chapter={chapter} />
      </section>
      <MakeVideo board={board} chapter={chapter} />
      <section aria-label="What goes in" className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">What goes in</h3>
        {needs.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {needs.map(({ part }) => (
              <li key={part} className="flex items-center gap-1.5 text-sm">
                <PartChip part={part} />
                <span className="tabular-nums">{chapter.needs[part]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Cuts board={board} />
    </aside>
  );
}

/**
 * Asks the agent, once, how each line is best shown and what each chapter is called. Off
 * until pressed, so nothing is spent on AI unless someone asks.
 */
export function SuggestScenes({ board }: { board: Board }) {
  const suggest = useAction(api.storyboards.storyboards.suggestScenes);
  const [pending, setPending] = useState(false);
  async function go() {
    setPending(true);
    try {
      const changed = await suggest({ storyboardId: board._id });
      toast.success(
        changed.scenes + changed.titles === 0
          ? "The agent would keep every scene as it is."
          : `New scenes for ${count(changed.scenes, "line")}, ${count(changed.titles, "chapter")} renamed.`,
      );
    } catch (caught) {
      toast.error(errorMessage(caught, "Scenes could not be suggested."));
    } finally {
      setPending(false);
    }
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending || board.takeCount === 0}
      onClick={() => void go()}
      title="The agent reads the lines once and picks a scene for each, and names the chapters."
    >
      <Bot />
      {pending ? "Suggesting…" : "Suggest scenes"}
    </Button>
  );
}
