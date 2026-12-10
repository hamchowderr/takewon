"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import usePresence from "@convex-dev/presence/react";
import { statusLabel } from "@takewon/review-core";
import { useMutation, useQuery } from "convex/react";
import { Check, ChevronRight, EllipsisVertical, RotateCcw, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { errorMessage } from "@/lib/catalog";
import { useNarrow } from "@/hooks/use-narrow";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { isStill } from "./clip-stage";
import { TeamClip } from "./team-clip";
import type { RoomData, Typing } from "@convex/lib/typing";

import type { Typist } from "./typing";
import { AGENT_PERSON, Face, type Person } from "./person";
import { ShareDialog } from "./share-dialog.paid";

type Present = NonNullable<ReturnType<typeof usePresence>>[number];
export type Here = Person & { client: boolean; typing: Typing };

/** Who has the room open: teammates from the team list, clients by the name they gave. */
function whoIsHere(present: Present[] | undefined, people: Person[]): Here[] {
  const here: Here[] = [];
  for (const state of present ?? []) {
    if (!state.online || here.some((entry) => entry.id === state.userId)) continue;
    const data = (state.data ?? {}) as RoomData;
    if (state.userId.startsWith("guest:")) {
      if (data.name)
        here.push({
          id: state.userId,
          name: data.name,
          image: null,
          client: true,
          typing: data.typing ?? null,
        });
      continue;
    }
    const person = people.find((entry) => entry.id === state.userId);
    if (person) here.push({ ...person, client: false, typing: data.typing ?? null });
  }
  return here;
}

/** The people who have this room open right now, clients included. */
export function HereNow({ here, me }: { here: Here[]; me: string }) {
  if (here.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <ul aria-label="Here now" className="flex -space-x-1.5">
        {here.slice(0, 5).map((person) => (
          <li key={person.id}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="ring-background relative block rounded-full ring-2">
                  <Face {...person} />
                  <span className="ring-background absolute right-0 bottom-0 size-2 rounded-full bg-emerald-500 ring-2" />
                  <span className="sr-only">{person.name}</span>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {person.id === me
                  ? `${person.name} (you)`
                  : person.client
                    ? `${person.name} (client)`
                    : person.name}
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
      <span className="text-muted-foreground text-xs whitespace-nowrap">
        {here.length === 1 ? "Only you here" : `${here.length} here now`}
      </span>
    </div>
  );
}

/** What the client answered through their share link. It never decides the review. */
function ClientVerdict({ verdict }: { verdict: { name: string; approved: boolean } }) {
  return (
    <Badge
      variant="outline"
      data-client-verdict={verdict.approved ? "approved" : "changes"}
      className={
        verdict.approved
          ? "border-emerald-600/40 text-emerald-700 dark:text-emerald-400"
          : "border-amber-600/40 text-amber-700 dark:text-amber-400"
      }
    >
      {verdict.approved ? <Check /> : <Undo2 />}
      {verdict.name} {verdict.approved ? "approved" : "wants changes"}
    </Badge>
  );
}

/** A clip as the list shows it; the team's view also counts its comments. */
type Listed = {
  _id: Id<"reviewClips">;
  title: string;
  versions: { url: string }[];
  comments?: number;
  open?: number;
};

export function ClipList({
  clips,
  selected,
  onSelect,
}: {
  clips: Listed[];
  selected: string;
  onSelect: (id: Id<"reviewClips">) => void;
}) {
  return (
    <nav
      aria-label="Clips in this review"
      data-tour-step-id="tour-review-clips"
      className="min-w-0 lg:w-44 lg:shrink-0 xl:w-56"
    >
      <ul className="flex gap-1 overflow-x-auto lg:max-h-full lg:flex-col lg:gap-2 lg:overflow-x-visible lg:overflow-y-auto">
        {clips.map((clip, at) => {
          const url = clip.versions[clip.versions.length - 1].url;
          const current = clip._id === selected;
          return (
            <li key={clip._id} className="w-44 shrink-0 lg:w-auto">
              <button
                type="button"
                aria-current={current}
                data-clip-id={clip._id}
                onClick={() => onSelect(clip._id)}
                className={cn(
                  "hover:bg-muted/70 focus-visible:ring-ring/50 flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left outline-none focus-visible:ring-3 lg:flex-col lg:items-stretch lg:gap-2 lg:p-2",
                  current && "bg-muted",
                )}
              >
                {/* A big picture of each clip on a wide screen, in its own shape. */}
                <span
                  data-clip-preview=""
                  className="relative flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black lg:h-auto lg:max-h-72 lg:w-full"
                >
                  {isStill(url) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={url}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover lg:h-auto lg:max-h-72"
                    />
                  ) : (
                    <video
                      src={`${url}#t=0.1`}
                      muted
                      playsInline
                      preload="metadata"
                      tabIndex={-1}
                      aria-hidden="true"
                      className="size-full object-cover lg:h-auto lg:max-h-72"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-1.5 hidden rounded-md bg-black/60 px-1.5 py-0.5 text-[0.7rem] font-medium text-white tabular-nums lg:block"
                  >
                    {at + 1}
                  </span>
                </span>
                <span className="flex min-w-0 flex-col gap-0.5 lg:px-0.5">
                  <span className="line-clamp-2 text-sm leading-snug font-medium">
                    {clip.title}
                  </span>
                  {clip.comments !== undefined && (
                    <span className="text-muted-foreground text-xs">
                      {clip.comments === 0
                        ? "No comments"
                        : clip.open === 0
                          ? "All resolved"
                          : `${clip.open} to resolve`}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * One review. `focus` opens it at a clip and a comment, as a link from a notification does
 * (/review/<id>?clip=<clipId>&comment=<commentId>).
 */
export function ReviewRoom(props: {
  reviewId: Id<"reviews">;
  focus?: { clip?: string; comment?: string };
}) {
  const review = useQuery(api.reviews.get, { reviewId: props.reviewId });
  // Someone who cannot open the review never joins its room, so nobody sees them there.
  if (review === undefined) return <Skeleton className="h-[70svh] rounded-xl" />;
  if (review === null || review.clips.length === 0) return <GoneRoom />;
  return <OpenRoom {...props} />;
}

function GoneRoom() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6">
      <p className="text-muted-foreground text-sm">
        This review is gone, or it belongs to another team.
      </p>
      <Button asChild size="sm" variant="outline">
        <Link href="/review" transitionTypes={["nav-back"]}>
          Back to Review
        </Link>
      </Button>
    </div>
  );
}

function OpenRoom({
  reviewId,
  focus,
}: {
  reviewId: Id<"reviews">;
  focus?: { clip?: string; comment?: string };
}) {
  const team = useActiveTeam();
  const router = useRouter();
  const review = useQuery(api.reviews.get, { reviewId });
  const roster = useQuery(api.reviews.people, { organizationId: team.id });
  // The heartbeat names the signed-in person itself; this id only keys the session.
  const present = usePresence(api.presence, reviewId, roster?.me ?? "loading");
  const decide = useMutation(api.reviews.decide);
  const reopen = useMutation(api.reviews.reopen);
  const remove = useMutation(api.reviews.remove);
  const [clipId, setClipId] = useState<Id<"reviewClips"> | null>(
    (focus?.clip as Id<"reviewClips"> | undefined) ?? null,
  );
  const [focusComment, setFocusComment] = useState<string | null>(focus?.comment ?? null);
  const [highlight, setHighlight] = useState<string | null>(null);
  // The version on screen for each clip; the newest until someone picks another.
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const narrow = useNarrow();

  if (review === undefined) return <Skeleton className="h-[70svh] rounded-xl" />;
  if (review === null || review.clips.length === 0) return <GoneRoom />;

  const index = Math.max(
    0,
    review.clips.findIndex((clip) => clip._id === clipId),
  );
  const clip = review.clips[index];
  const version = Math.min(versions[clip._id] ?? clip.versions.length, clip.versions.length);
  const people = roster?.people ?? [];
  const decider = people.find((person) => person.id === review.decidedBy);
  const here = roster ? whoIsHere(present, people) : [];
  const typists: Typist[] = here
    .filter(
      (person) =>
        person.id !== roster?.me &&
        person.typing?.clipId === clip._id &&
        person.typing.version === version,
    )
    .map((person) => ({ id: person.id, name: person.name, threadId: person.typing!.threadId }));

  // Comments still open across every clip: approving with them is allowed, but asked first.
  const stillOpen = review.clips.reduce((sum, each) => sum + each.open, 0);
  const approve = () =>
    act(() => decide({ reviewId, approved: true }), "The approval could not be saved.");

  async function act(run: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    try {
      await run();
    } catch (error) {
      toast.error(errorMessage(error, fallback));
    } finally {
      setBusy(false);
    }
  }

  const decision =
    review.status === "open" ? (
      <div
        className={cn("flex items-center gap-2", narrow && "grid grid-cols-2")}
        data-tour-step-id="tour-review-decide"
      >
        <Button
          variant="outline"
          size={narrow ? "lg" : "sm"}
          className={cn(narrow && "h-11")}
          disabled={busy}
          onClick={() =>
            act(() => decide({ reviewId, approved: false }), "The decision could not be saved.")
          }
        >
          <Undo2 />
          Ask for changes
        </Button>
        <Button
          size={narrow ? "lg" : "sm"}
          className={cn(narrow && "h-11")}
          disabled={busy}
          onClick={() => (stillOpen > 0 ? setConfirming(true) : approve())}
        >
          <Check />
          Approve
        </Button>
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Approve with {stillOpen} {stillOpen === 1 ? "comment" : "comments"} still open?
              </AlertDialogTitle>
              <AlertDialogDescription>
                The open {stillOpen === 1 ? "comment stays" : "comments stay"} in the room, and you
                can still resolve {stillOpen === 1 ? "it" : "them"} after approving.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep reviewing</AlertDialogCancel>
              <AlertDialogAction onClick={() => void approve()}>Approve anyway</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    ) : null;

  const runNote = review.holdsRun && (
    <p
      className={cn(
        "text-muted-foreground",
        narrow ? "text-xs" : "bg-muted/60 rounded-lg px-3 py-2 text-sm",
      )}
    >
      An automation is paused on this review. Approving sends these files on to its next step;
      asking for changes stops the run.
    </p>
  );

  return (
    // Exactly the height that is left under the top bar (4rem, plus the page's 1rem bottom
    // padding; 2rem with the frame on a wide screen), so the page itself never scrolls. On a
    // wide screen the clip gets every bit of that height. On a narrow one, a phone, the room
    // scrolls inside and the decision stays at the bottom, under the thumb, taking its own
    // room rather than covering the clips.
    <div className="flex h-[calc(100dvh-5rem)] flex-col gap-3 lg:h-[calc(100svh-6rem)] lg:min-h-[36rem]">
      <div
        data-room-scroll
        className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 max-lg:space-y-3 lg:contents"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-sm max-lg:basis-0 lg:basis-auto"
          >
            <Link
              href="/review"
              transitionTypes={["nav-back"]}
              className="text-muted-foreground hover:text-foreground"
            >
              Review
            </Link>
            <ChevronRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            <h1 className="truncate font-medium">{review.title}</h1>
          </nav>

          {roster && !narrow && <HereNow here={here} me={roster.me} />}

          <div className={cn("flex items-center gap-2", narrow ? "-mr-2 gap-0" : "flex-wrap")}>
            <StartPageTour tourId="review-room" />
            {review.clientVerdict && !narrow && <ClientVerdict verdict={review.clientVerdict} />}
            <ShareDialog reviewId={reviewId} compact={narrow} />
            {review.status === "open" ? (
              !narrow && decision
            ) : (
              <Badge variant={review.status === "approved" ? "default" : "destructive"}>
                {review.status === "approved" && <Check />}
                {statusLabel(review.status)}
                {decider ? ` by ${decider.name}` : ""}
                {stillOpen > 0 && ` · ${stillOpen} open`}
              </Badge>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size={narrow ? "icon" : "icon-sm"} aria-label="More">
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {review.status !== "open" && (
                  <DropdownMenuItem
                    onSelect={() => act(() => reopen({ reviewId }), "That could not be saved.")}
                  >
                    <RotateCcw />
                    Put back in review
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    act(async () => {
                      await remove({ reviewId });
                      router.push("/review", { transitionTypes: ["nav-back"] });
                    }, "The review could not be deleted.")
                  }
                >
                  <Trash2 />
                  Delete review
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Second line on a narrow screen: who is here, and what the client said. */}
          {narrow && (roster || review.clientVerdict) && (
            <div className="flex basis-full flex-wrap items-center gap-2">
              {roster && <HereNow here={here} me={roster.me} />}
              {review.clientVerdict && <ClientVerdict verdict={review.clientVerdict} />}
            </div>
          )}
        </div>

        {!narrow && runNote}

        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          {review.clips.length > 1 && (
            <ClipList
              clips={review.clips}
              selected={clip._id}
              onSelect={(id) => {
                setFocusComment(null);
                setHighlight(null);
                setClipId(id);
              }}
            />
          )}
          <TeamClip
            key={`${clip._id}:${version}`}
            review={review}
            clip={clip}
            index={index}
            version={version}
            people={[AGENT_PERSON, ...people]}
            onVersion={(next) => setVersions((current) => ({ ...current, [clip._id]: next }))}
            focus={focusComment}
            highlight={highlight}
            typing={typists}
            onFocused={(threadId) => {
              setFocusComment(null);
              setHighlight(threadId);
            }}
          />
        </div>
      </div>

      {narrow && decision && (
        <div data-decision-bar className="flex flex-col gap-2 pb-[env(safe-area-inset-bottom)]">
          {runNote}
          {decision}
        </div>
      )}
    </div>
  );
}
