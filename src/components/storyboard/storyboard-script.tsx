"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { aboutLength, count, readScript, secondsFor, takeCount } from "@convex/lib/storyboard";
import { useMutation, useQuery } from "convex/react";
import { FileVideo } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";

import type { Board } from "./types";

const EXAMPLE = [
  "## Cold open",
  "[Full Screen · You] The first thing you say.",
  "[Panel · Graphic] A line with points shown beside you.",
  "",
  "## The next chapter",
  "[Full Graphic · Graphic] A line said over a graphic.",
].join("\n");

/** A sum of what the script holds, shown while it is typed. */
function ScriptSum({ text }: { text: string }) {
  const script = readScript(text);
  const takes = takeCount(script);
  if (takes === 0) return <span>No takes yet</span>;
  return (
    <span>
      {count(script.chapters.length, "chapter")} · {count(takes, "take")} ·{" "}
      {aboutLength(
        secondsFor(script.chapters.flatMap((chapter) => chapter.takes.map((take) => take.line))),
      )}
    </span>
  );
}

function ScriptHelp() {
  return (
    <p className="text-muted-foreground text-sm">
      A line starting with <code>##</code> starts a chapter. Every other line is a take you say. Put
      the scene and anything shown with it in brackets first, such as <code>[Panel · Graphic]</code>
      . Scenes: Full Screen, Panel, Centre, Full Graphic, Circle. Shown with you: Graphic, Page
      recording, Your screen.
    </p>
  );
}

/**
 * Adds the lines drafted from one of the team's uploads to the project's storyboard, so a
 * project can gather several recordings. Shows nothing while no upload has a draft.
 */
export function GatherFromUpload({
  projectId,
  organizationId,
  label = "Add an upload's lines",
  variant = "outline",
}: {
  projectId: Id<"projects">;
  organizationId: string;
  label?: string;
  variant?: "outline" | "default";
}) {
  const drafts = useQuery(api.storyboards.storyboards.uploadDrafts, { organizationId });
  const gather = useMutation(api.storyboards.storyboards.gatherUploadDraft);
  const [pending, setPending] = useState(false);
  if (!drafts || drafts.length === 0) return null;

  async function add(libraryItemId: Id<"libraryItems">, title: string) {
    setPending(true);
    try {
      const added = await gather({ projectId, libraryItemId });
      toast.success(
        `Added ${count(added.takes, "line")} in ${count(added.chapters, "chapter")} from ${title}.`,
      );
    } catch (caught) {
      toast.error(errorMessage(caught, "Those lines could not be added."));
    } finally {
      setPending(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant={variant} disabled={pending}>
          <FileVideo />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuLabel>Uploads with a drafted storyboard</DropdownMenuLabel>
        {drafts.map((draft) => (
          <DropdownMenuItem
            key={draft.libraryItemId}
            onSelect={() => void add(draft.libraryItemId, draft.title)}
          >
            <span className="text-muted-foreground font-mono text-xs">{draft.shortId}</span>
            <span className="min-w-0 flex-1 truncate">{draft.title}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What a project shows before it has a storyboard: a place to paste or write one. */
export function StartStoryboard({
  projectId,
  organizationId,
}: {
  projectId: Id<"projects">;
  organizationId: string;
}) {
  const create = useMutation(api.storyboards.storyboards.create);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);

  async function start(script?: string) {
    setPending(true);
    try {
      await create({ projectId, ...(script ? { script } : {}) });
    } catch (caught) {
      toast.error(errorMessage(caught, "The storyboard could not be started."));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="Start a storyboard" className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">Plan the video line by line</h2>
        <p className="text-muted-foreground text-sm">
          A storyboard lays out every line of the video in chapters, with the scene it is shown in
          and what goes into it, so you can see what is still to record before anything is edited.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <GatherFromUpload
          projectId={projectId}
          organizationId={organizationId}
          label="Start from an upload"
          variant="default"
        />
        <span className="text-muted-foreground text-sm">
          Every upload gets a storyboard drafted from what was said in it. Start from one, then add
          more uploads to gather them here.
        </span>
      </div>
      <Textarea
        aria-label="Script"
        value={text}
        placeholder={EXAMPLE}
        onChange={(event) => setText(event.target.value)}
        className="min-h-56 font-mono text-sm"
      />
      <ScriptHelp />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || !text.trim()} onClick={() => void start(text)}>
          Make the storyboard
        </Button>
        <Button variant="ghost" disabled={pending} onClick={() => void start()}>
          Start empty
        </Button>
        {text.trim() && (
          <span className="text-muted-foreground text-sm">
            <ScriptSum text={text} />
          </span>
        )}
      </div>
    </section>
  );
}

/** The whole storyboard as text, to change many takes at once. */
export function ScriptEditor({ board }: { board: Board }) {
  const script = useQuery(api.storyboards.storyboards.script, { storyboardId: board._id });
  const write = useMutation(api.storyboards.storyboards.writeFromScript);
  const [text, setText] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const shown = text ?? script ?? "";

  async function save() {
    setPending(true);
    try {
      const done = await write({ storyboardId: board._id, script: shown });
      setText(null);
      toast.success(`Saved: ${count(done.chapters, "chapter")}, ${count(done.takes, "take")}.`);
    } catch (caught) {
      toast.error(errorMessage(caught, "The script could not be saved."));
    } finally {
      setPending(false);
    }
  }

  if (script === undefined) return <Skeleton className="h-96 rounded-xl" />;
  return (
    <section aria-label="Whole script" className="flex max-w-4xl flex-col gap-3">
      <Textarea
        aria-label="Script"
        value={shown}
        onChange={(event) => setText(event.target.value)}
        className="min-h-[32rem] font-mono text-sm leading-relaxed"
      />
      <ScriptHelp />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || text === null || !shown.trim()} onClick={() => void save()}>
          Save script
        </Button>
        {text !== null && (
          <Button variant="ghost" onClick={() => setText(null)}>
            Undo changes
          </Button>
        )}
        <span className="text-muted-foreground text-sm">
          <ScriptSum text={shown} /> · Takes whose line stays the same keep their files.
        </span>
      </div>
    </section>
  );
}
