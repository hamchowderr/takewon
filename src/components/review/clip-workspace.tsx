"use client";

import type { Id } from "@convex/_generated/dataModel";
import type { Shape } from "@takewon/review-core";
import { threadComments } from "@takewon/review-core";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { ClipStage, isStill, type Mark } from "./clip-stage";
import { CommentPanel, type RoomComment } from "./comment-panel";
import { CompareButton, CompareStage } from "./compare-stage";
import { MarkTools, useFrameDrawing } from "./frame-drawing";
import type { Person } from "./person";
import type { Typist } from "./typing";

/** What a new comment or reply carries to the backend. */
type NewComment = {
  body: string;
  time: number;
  version: number;
  parentId: Id<"reviewComments"> | undefined;
  drawing: Shape[] | undefined;
};

type Props = {
  clip: { _id: Id<"reviewClips">; title: string; versions: { url: string }[] };
  version: number;
  onVersion: (version: number) => void;
  /** Every comment on the clip, or undefined while they load. */
  comments: RoomComment[] | undefined;
  /** Comments deleted a moment ago, kept out of view while the undo lasts. */
  hidden: ReadonlySet<string>;
  /** Shown before the clip title, such as "Clip 2 of 5 · ". */
  label?: ReactNode;
  /** More buttons after the version switch. */
  actions?: ReactNode;
  people: Person[];
  /** A client's view: no resolving, no agent. */
  guest?: boolean;
  typing: Typist[];
  onTyping: (threadId: string | null, active: boolean) => void;
  save: (comment: NewComment) => Promise<string>;
  onDelete: (id: string) => void;
  onResolve?: (id: string, resolved: boolean) => void;
  onAskAgain?: (id: string) => void;
  /** A comment to open at, such as one a notification links to. */
  focus?: string | null;
  /** The thread marked when the room was opened at a comment. */
  highlight?: string | null;
  onFocused?: (threadId: string | null) => void;
};

/** One clip at one version: the player beside its conversation. */
export function ClipWorkspace(props: Props) {
  const { clip, version, onVersion, comments, hidden, highlight = null } = props;
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);

  const url = clip.versions[version - 1].url;
  const timed = !isStill(url);
  const threads = threadComments(
    (comments ?? []).filter((entry) => entry.version === version && !hidden.has(entry.id)),
  );
  const marks: Mark[] = threads.map(({ root }) => ({
    id: root.id,
    time: root.time,
    authorId: root.authorId,
    authorName: root.authorName,
    resolved: root.resolved,
  }));
  const sketch = useFrameDrawing({ video, threads, active: active ?? highlight, time, playing });

  function seek(seconds: number) {
    const player = video.current;
    if (!player) return;
    player.currentTime = seconds;
    setTime(seconds);
  }

  /** Picks a thread; one with a drawing also stops the clip at its moment to show it. */
  function pick(id: string | null) {
    setActive(id);
    const root = threads.find((thread) => thread.root.id === id)?.root;
    if (root?.drawing && !sketch.marking) {
      video.current?.pause();
      seek(root.time);
    }
  }

  useFocus({ ...props, seek });

  async function send(body: string, parentId?: string) {
    try {
      const id = await props.save({
        body,
        time: timed ? (video.current?.currentTime ?? time) : 0,
        version,
        parentId: parentId as Id<"reviewComments"> | undefined,
        drawing: parentId ? undefined : sketch.pending,
      });
      if (!parentId) {
        sketch.sent();
        setActive(id);
      }
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "The comment could not be saved."));
      return false;
    }
  }

  if (comparing) {
    return (
      <CompareStage
        title={clip.title}
        versions={clip.versions}
        initial={version}
        onClose={(next) => {
          setComparing(false);
          onVersion(next);
        }}
      />
    );
  }

  return (
    <div className="stage-row flex min-h-0 min-w-0 flex-1 flex-col gap-3 lg:flex-row">
      <ClipStage
        url={url}
        video={video}
        time={time}
        duration={duration}
        playing={playing}
        marks={marks}
        activeMark={active}
        onTime={setTime}
        onDuration={(seconds) => setDuration(Number.isFinite(seconds) ? seconds : 0)}
        onPlaying={setPlaying}
        onSeek={seek}
        drawing={sketch.stage}
        footer={<MarkTools {...sketch.tools} />}
        onMark={(mark) => {
          video.current?.pause();
          seek(mark.time);
          setActive(mark.id);
          document
            .getElementById(`thread-${mark.id}`)
            ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }}
        header={
          <>
            <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
              {props.label && <span className="text-zinc-400">{props.label}</span>}
              {clip.title}
            </h2>
            <VersionSwitch count={clip.versions.length} version={version} onVersion={onVersion} />
            {clip.versions.length > 1 && <CompareButton onClick={() => setComparing(true)} />}
            {props.actions}
          </>
        }
      />
      <CommentPanel
        guest={props.guest}
        threads={threads}
        loading={comments === undefined}
        people={props.people}
        timed={timed}
        moment={time}
        active={active ?? highlight}
        onActive={pick}
        drawing={sketch.composer}
        typing={props.typing}
        onTyping={props.onTyping}
        onSeek={(seconds) => {
          video.current?.pause();
          seek(seconds);
        }}
        // A note is about what is on screen, so the clip holds still while it is written.
        onComposerFocus={() => video.current?.pause()}
        onSend={send}
        onResolve={props.onResolve}
        onDelete={props.onDelete}
        onAskAgain={props.onAskAgain}
      />
    </div>
  );
}

/** Opening at a comment: its version, its moment, and its thread in view. */
function useFocus({
  focus = null,
  comments,
  version,
  onVersion,
  onFocused,
  seek,
}: Props & { seek: (seconds: number) => void }) {
  const open = useEffectEvent(() => {
    if (!focus || comments === undefined) return;
    const root = threadOf(comments, focus);
    if (root && root.version !== version) return onVersion(root.version);
    if (root) {
      seek(root.time);
      document
        .getElementById(`thread-${root.id}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    onFocused?.(root?.id ?? null);
  });
  useEffect(() => open(), [focus, comments, version]);
}

/** The thread a comment belongs to: the comment itself, or the one it answers. */
function threadOf(comments: RoomComment[], id: string) {
  const found = comments.find((entry) => entry.id === id);
  if (!found?.parentId) return found;
  return comments.find((entry) => entry.id === found.parentId);
}

/** The buttons that switch between a clip's versions; nothing for a single version. */
function VersionSwitch({
  count,
  version,
  onVersion,
}: {
  count: number;
  version: number;
  onVersion: (version: number) => void;
}) {
  if (count < 2) return null;
  return (
    <div role="group" aria-label="Version" className="flex rounded-lg bg-white/10 p-0.5 text-xs">
      {Array.from({ length: count }, (_, at) => (
        <button
          key={at}
          type="button"
          aria-pressed={version === at + 1}
          onClick={() => onVersion(at + 1)}
          className={cn(
            "rounded-md px-2.5 py-1 text-zinc-300 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white/60",
            version === at + 1 && "bg-white/20 font-medium text-white",
          )}
        >
          Version {at + 1}
        </button>
      ))}
    </div>
  );
}
