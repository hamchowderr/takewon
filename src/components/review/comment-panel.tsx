"use client";

import { formatMoment, type Shape, splitBody, type Thread } from "@takewon/review-core";
import {
  ChevronRight,
  CircleCheck,
  PenLine,
  Reply,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

import { Composer } from "./composer";
import type { ComposerDrawing } from "./frame-drawing";
import { type Typist, TypingLine } from "./typing";
import { Face, type Person } from "./person";

export type RoomComment = {
  id: string;
  parentId: string | null;
  version: number;
  time: number;
  body: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  resolved: boolean;
  mine: boolean;
  /** Written by a client through the review's share link. */
  client?: boolean;
  /** Marks drawn over the paused frame; only a thread's first comment has them. */
  drawing?: Shape[] | null;
  /** Set on the agent's answer to an "@Agent" comment. */
  agent: { askedBy: string; state: "thinking" | "answered" | "failed" } | null;
};

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function when(at: number): string {
  const date = new Date(at);
  const today = new Date().toDateString() === date.toDateString();
  return today ? clock.format(date) : `${day.format(date)}, ${clock.format(date)}`;
}

/** The time chip: the theme colour, faint behind and full in front, readable in light and dark. */
export const MOMENT =
  "bg-accent text-accent-foreground hover:bg-selected focus-visible:ring-ring/50 mr-1.5 inline-flex rounded-md px-1.5 py-px align-baseline font-mono text-xs font-medium tabular-nums outline-none focus-visible:ring-3";

function Body({ text, people, moment }: { text: string; people: Person[]; moment?: ReactNode }) {
  return (
    <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
      {moment}
      {splitBody(text, people).map((part, index) =>
        part.mention ? (
          <span
            key={index}
            className="bg-accent text-accent-foreground rounded px-1 py-0.5 font-medium"
          >
            {part.text}
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </p>
  );
}

function Entry({
  comment,
  people,
  small,
  timed,
  actions,
  onSeek,
  onDelete,
  onAskAgain,
}: {
  comment: RoomComment;
  people: Person[];
  small?: boolean;
  /** Whether to show the moment; replies and comments on a still do not. */
  timed: boolean;
  /** Buttons at the end of the first line, such as resolving the thread. */
  actions?: ReactNode;
  onSeek: (seconds: number) => void;
  onDelete: (id: string) => void;
  onAskAgain: (id: string) => void;
}) {
  const author = people.find((person) => person.id === comment.authorId);
  const agent = comment.agent;
  const asker = agent ? people.find((person) => person.id === agent.askedBy) : undefined;
  return (
    <div className="group/entry flex gap-2.5">
      <Face
        id={comment.authorId}
        name={comment.authorName}
        image={author?.image}
        className={small ? "mt-0.5 size-5 text-[0.5rem]" : "mt-px"}
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-h-7 items-center gap-x-2">
          <span className="truncate text-sm font-medium">{comment.authorName}</span>
          {comment.client && (
            <span className="bg-muted text-muted-foreground shrink-0 rounded-md px-1.5 text-[0.7rem] leading-5">
              Client
            </span>
          )}
          {agent && asker && (
            <span className="text-muted-foreground shrink-0 text-xs">
              for {asker.name.split(" ")[0]}
            </span>
          )}
          {comment.drawing && (
            <span
              role="img"
              aria-label="Has a drawing on the frame"
              title="Has a drawing on the frame"
            >
              <PenLine className="text-muted-foreground size-3 shrink-0" aria-hidden="true" />
            </span>
          )}
          <span className="text-muted-foreground shrink-0 text-xs whitespace-nowrap">
            {when(comment.createdAt)}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-0.5">
            {comment.mine && (
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(comment.id);
                }}
                aria-label={agent ? "Delete this answer" : "Delete your comment"}
                className="text-muted-foreground hover:text-destructive opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              >
                {/* A touch screen has no hover to reveal it, so there it always shows. */}
                <Trash2 />
              </Button>
            )}
            {actions}
          </span>
        </div>
        {agent?.state === "thinking" ? (
          <p role="status" className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <span className="bg-primary size-1.5 animate-pulse motion-reduce:animate-none rounded-full" />
            Looking at the clip
          </p>
        ) : agent?.state === "failed" ? (
          <div className="flex flex-col items-start gap-1">
            <p className="text-muted-foreground text-sm">{comment.body}</p>
            {comment.mine && (
              <Button variant="outline" size="xs" onClick={() => onAskAgain(comment.id)}>
                <RotateCw />
                Ask again
              </Button>
            )}
          </div>
        ) : (
          <Body
            text={comment.body}
            people={people}
            moment={
              timed ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSeek(comment.time);
                  }}
                  aria-label={`Jump to ${formatMoment(comment.time)}`}
                  className={MOMENT}
                >
                  {formatMoment(comment.time)}
                </button>
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  );
}

/** The conversation about one clip: threads in the order of the clip, and where to write. */
export function CommentPanel({
  threads,
  loading,
  people,
  timed,
  moment,
  active,
  onSeek,
  onActive,
  onComposerFocus,
  onSend,
  onResolve,
  onDelete,
  onAskAgain,
  guest = false,
  drawing,
  typing = [],
  onTyping,
}: {
  threads: Thread<RoomComment>[];
  loading: boolean;
  people: Person[];
  timed: boolean;
  moment: number;
  active: string | null;
  onSeek: (seconds: number) => void;
  onActive: (id: string | null) => void;
  onComposerFocus: () => void;
  onSend: (body: string, parentId?: string) => Promise<boolean>;
  onResolve?: (id: string, resolved: boolean) => void;
  onDelete: (id: string) => void;
  onAskAgain?: (id: string) => void;
  /** Someone outside the team, through a share link: no resolving, no tagging. */
  guest?: boolean;
  /** Drawing on the frame with the next comment. */
  drawing?: ComposerDrawing;
  /** Others writing on this clip and version right now. */
  typing?: Typist[];
  /** Told when this person starts or stops writing, and where. */
  onTyping?: (threadId: string | null, active: boolean) => void;
}) {
  const typingIn = (threadId: string | null) =>
    typing.filter((typist) => typist.threadId === threadId).map((typist) => typist.name);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const openThreads = threads.filter((thread) => !thread.root.resolved);
  const resolvedThreads = threads.filter((thread) => thread.root.resolved);
  // A resolved thread picked from the clip's timeline opens the folded list so it can be seen.
  const resolvedOpen = showResolved || resolvedThreads.some((thread) => thread.root.id === active);
  const askAgain = onAskAgain ?? (() => {});

  function card({ root, replies }: Thread<RoomComment>) {
    const picked = active === root.id;
    return (
      <li
        key={root.id}
        id={`thread-${root.id}`}
        onClick={() => onActive(root.id)}
        className={cn(
          "group/thread bg-card flex flex-col gap-2.5 rounded-xl px-3 pt-2.5 pb-2 transition-shadow",
          picked && "ring-primary/60 ring-2",
        )}
      >
        <Entry
          comment={root}
          people={people}
          timed={timed}
          onSeek={onSeek}
          onDelete={onDelete}
          onAskAgain={askAgain}
          actions={
            onResolve && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={root.resolved ? "Reopen" : "Resolve"}
                title={root.resolved ? "Reopen" : "Resolve"}
                onClick={(event) => {
                  event.stopPropagation();
                  onResolve(root.id, !root.resolved);
                }}
                className={cn(
                  "text-muted-foreground hover:text-foreground",
                  // Shown on hover like the other products do; always on a touch screen.
                  !root.resolved &&
                    !picked &&
                    "opacity-0 group-hover/thread:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              >
                <CircleCheck className={root.resolved ? "text-emerald-600" : undefined} />
              </Button>
            )
          }
        />
        {replies.length > 0 && (
          <div className="ml-9 flex flex-col gap-2.5">
            {replies.map((reply) => (
              <Entry
                key={reply.id}
                comment={reply}
                people={people}
                small
                timed={false}
                onSeek={onSeek}
                onDelete={onDelete}
                onAskAgain={askAgain}
              />
            ))}
          </div>
        )}
        <TypingLine names={typingIn(root.id)} className="ml-9" />
        {replyTo === root.id ? (
          <div className="ml-9 pb-1">
            <Composer
              people={people}
              placeholder="Reply"
              autoFocus
              onTyping={(active) => onTyping?.(root.id, active)}
              onSend={async (body) => {
                const saved = await onSend(body, root.id);
                if (saved) setReplyTo(null);
                return saved;
              }}
            />
          </div>
        ) : (
          <div className="ml-7 flex items-center">
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-foreground"
              onClick={(event) => {
                event.stopPropagation();
                setReplyTo(root.id);
              }}
            >
              <Reply />
              Reply
            </Button>
          </div>
        )}
      </li>
    );
  }

  /** A resolved thread folded to one line; picking it opens the whole thread. */
  function line(thread: Thread<RoomComment>) {
    const { root, replies } = thread;
    if (active === root.id) return card(thread);
    const author = people.find((person) => person.id === root.authorId);
    return (
      <li key={root.id} id={`thread-${root.id}`} className="group/line flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            onActive(root.id);
            if (timed) onSeek(root.time);
          }}
          className="text-muted-foreground hover:bg-surface-hover focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left text-sm outline-none focus-visible:ring-3"
        >
          <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-label="Resolved" />
          <Face
            id={root.authorId}
            name={root.authorName}
            image={author?.image}
            className="size-5 text-[0.5rem]"
          />
          {timed && (
            <span className="shrink-0 font-mono text-xs tabular-nums">
              {formatMoment(root.time)}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">{root.body}</span>
          {replies.length > 0 && (
            <span className="shrink-0 text-xs">
              {replies.length === 1 ? "1 reply" : `${replies.length} replies`}
            </span>
          )}
        </button>
        {onResolve && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Reopen"
            title="Reopen"
            onClick={() => onResolve(root.id, false)}
            className="text-muted-foreground hover:text-foreground opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
          >
            <RotateCcw />
          </Button>
        )}
      </li>
    );
  }

  return (
    <section
      aria-label="Comments"
      data-tour-step-id="tour-review-comments"
      className="bg-surface flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl lg:min-h-96 lg:w-[25rem] lg:flex-none 2xl:w-[28rem]"
    >
      <header className="flex items-baseline gap-2 px-4 pt-3.5 pb-2.5">
        <h2 className="text-sm font-semibold">Comments</h2>
        <span className="text-muted-foreground text-xs">
          {threads.length === 0
            ? "None on this clip yet"
            : openThreads.length === 0
              ? "All resolved"
              : `${openThreads.length} to resolve`}
        </span>
      </header>

      {/* Stacked under the clip on a narrow screen, the box to write in comes straight after
        the clip and the conversation follows, so a note is a pause and a tap away. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5 max-lg:order-2">
        {loading ? null : threads.length === 0 ? (
          <p className="text-muted-foreground px-1.5 py-4 text-sm">
            {guest
              ? timed
                ? "Pause where something needs a change and write it in the box. Your note stays pinned to that moment for the team."
                : "Write a note in the box. The team sees it straight away."
              : timed
                ? "Pause where something needs a note and write it in the box. It stays pinned to that moment for the whole team. Tag @Agent to ask the agent about that moment."
                : "Write a note in the box. The whole team sees it here. Tag @Agent to ask the agent."}
          </p>
        ) : (
          <>
            {openThreads.length > 0 && (
              <ol aria-label="Open threads" className="flex flex-col gap-2">
                {openThreads.map(card)}
              </ol>
            )}
            {resolvedThreads.length > 0 && (
              <Collapsible open={resolvedOpen} onOpenChange={setShowResolved}>
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground hover:text-foreground mt-2 data-[state=open]:[&>svg]:rotate-90"
                  >
                    <ChevronRight className="transition-transform" />
                    {resolvedThreads.length} resolved
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent asChild>
                  <ol aria-label="Resolved threads" className="mt-1 flex flex-col gap-1">
                    {resolvedThreads.map(line)}
                  </ol>
                </CollapsibleContent>
              </Collapsible>
            )}
          </>
        )}
      </div>

      <div className="flex flex-col gap-1.5 p-3 max-lg:order-1 max-lg:pt-0">
        <TypingLine names={typingIn(null)} className="px-1" />
        <Composer
          people={people}
          moment={timed ? moment : undefined}
          label={timed ? "Comment at this moment" : "Comment"}
          placeholder="Leave a comment…"
          hint={guest ? "Enter to send" : "@ to tag · Enter to send"}
          onFocus={onComposerFocus}
          onTyping={(active) => onTyping?.(null, active)}
          onSend={(body) => onSend(body)}
          tools={
            drawing && (
              <>
                <Button
                  type="button"
                  variant={drawing.drawing ? "secondary" : "ghost"}
                  size={drawing.count > 0 ? "sm" : "icon-sm"}
                  aria-label="Draw on the frame"
                  data-tour-step-id="tour-review-draw"
                  aria-pressed={drawing.drawing}
                  onClick={drawing.onToggle}
                  className={drawing.count > 0 ? "h-7 gap-1 px-2 text-xs" : undefined}
                >
                  <PenLine />
                  {drawing.count > 0 && (
                    <span>{drawing.count === 1 ? "1 mark" : `${drawing.count} marks`}</span>
                  )}
                </Button>
                {drawing.count > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove the drawing"
                    onClick={drawing.onRemove}
                  >
                    <X />
                  </Button>
                )}
              </>
            )
          }
        />
      </div>
    </section>
  );
}
