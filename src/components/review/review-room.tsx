"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import usePresence from "@convex-dev/presence/react";

import { useMutation, useQuery } from "convex/react";
import { Check, ChevronRight, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";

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
import { DecisionButtons, RoomMenu, RunNote, StatusBadge } from "./room-controls";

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
  const review = useQuery(api.review.reviews.get, { reviewId: props.reviewId });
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
  const router = useRouter();
  const review = useQuery(api.review.reviews.get, { reviewId });
  const { me, people, here } = useRoomPeople(reviewId);
  const decide = useMutation(api.review.reviews.decide);
  const reopen = useMutation(api.review.reviews.reopen);
  const remove = useMutation(api.review.reviews.remove);
  const [clipId, setClipId] = useState<Id<"reviewClips"> | null>(
    (focus?.clip as Id<"reviewClips"> | undefined) ?? null,
  );
  const [focusComment, setFocusComment] = useState<string | null>(focus?.comment ?? null);
  const [highlight, setHighlight] = useState<string | null>(null);
  // The version on screen for each clip; the newest until someone picks another.
  const [versions, setVersions] = useState<Record<string, number>>({});
  const { busy, act } = useBusyAction();
  const narrow = useNarrow();

  if (review === undefined) return <Skeleton className="h-[70svh] rounded-xl" />;
  if (review === null || review.clips.length === 0) return <GoneRoom />;

  const { index, clip, version } = onScreen(review.clips, clipId, versions);
  const decider = people.find((person) => person.id === review.decidedBy);
  const typists = typistsOn(here, me, clip._id, version);

  // Comments still open across every clip: approving with them is allowed, but asked first.
  const stillOpen = review.clips.reduce((sum, each) => sum + each.open, 0);
  const approve = () =>
    act(() => decide({ reviewId, approved: true }), "The approval could not be saved.");

  const decision =
    review.status === "open" ? (
      <DecisionButtons
        narrow={narrow}
        busy={busy}
        stillOpen={stillOpen}
        onAskChanges={() =>
          act(() => decide({ reviewId, approved: false }), "The decision could not be saved.")
        }
        onApprove={approve}
      />
    ) : null;

  const runNote = review.holdsRun && <RunNote narrow={narrow} />;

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
        <RoomHeader
          reviewId={reviewId}
          title={review.title}
          verdict={review.clientVerdict}
          me={me}
          here={here}
          narrow={narrow}
          end={
            review.status === "open" ? (
              !narrow && decision
            ) : (
              <StatusBadge status={review.status} decider={decider?.name} stillOpen={stillOpen} />
            )
          }
          menu={
            <RoomMenu
              reopenable={review.status !== "open"}
              narrow={narrow}
              onReopen={() => act(() => reopen({ reviewId }), "That could not be saved.")}
              onDelete={() =>
                act(async () => {
                  await remove({ reviewId });
                  router.push("/review", { transitionTypes: ["nav-back"] });
                }, "The review could not be deleted.")
              }
            />
          }
        />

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

/** Who else is typing on the clip and version on screen. */
function typistsOn(
  here: ReturnType<typeof whoIsHere>,
  me: string | undefined,
  clipId: string,
  version: number,
): Typist[] {
  return here
    .filter(
      (person) =>
        person.id !== me && person.typing?.clipId === clipId && person.typing.version === version,
    )
    .map((person) => ({ id: person.id, name: person.name, threadId: person.typing!.threadId }));
}

/** The room's top line: where you are, who is here, sharing, the decision and the menu. */
function RoomHeader({
  reviewId,
  title,
  verdict,
  me,
  here,
  narrow,
  end,
  menu,
}: {
  reviewId: Id<"reviews">;
  title: string;
  verdict?: { name: string; approved: boolean } | null;
  /** Set once the roster has loaded. */
  me?: string;
  here: Here[];
  narrow: boolean;
  /** The decision buttons, or the badge with what was decided. */
  end: ReactNode;
  menu: ReactNode;
}) {
  return (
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
        <h1 className="truncate font-medium">{title}</h1>
      </nav>

      {me !== undefined && !narrow && <HereNow here={here} me={me} />}

      <div className={cn("flex items-center gap-2", narrow ? "-mr-2 gap-0" : "flex-wrap")}>
        <StartPageTour tourId="review-room" />
        {verdict && !narrow && <ClientVerdict verdict={verdict} />}
        <ShareDialog reviewId={reviewId} compact={narrow} />
        {end}
        {menu}
      </div>

      {/* Second line on a narrow screen: who is here, and what the client said. */}
      {narrow && (me !== undefined || verdict) && (
        <div className="flex basis-full flex-wrap items-center gap-2">
          {me !== undefined && <HereNow here={here} me={me} />}
          {verdict && <ClientVerdict verdict={verdict} />}
        </div>
      )}
    </div>
  );
}

/** The clip on screen (the first when none is picked) and the version shown of it. */
function onScreen<Clip extends { _id: string; versions: unknown[] }>(
  clips: Clip[],
  clipId: string | null,
  versions: Record<string, number>,
) {
  const index = Math.max(
    0,
    clips.findIndex((clip) => clip._id === clipId),
  );
  const clip = clips[index];
  const version = Math.min(versions[clip._id] ?? clip.versions.length, clip.versions.length);
  return { index, clip, version };
}

/** Runs one save at a time: busy while it runs, and a failure shows as a toast. */
function useBusyAction() {
  const [busy, setBusy] = useState(false);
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
  return { busy, act };
}

/**
 * The team's people and who of them is in this room now. `me` is unset until the
 * roster loads, and nobody counts as here until then.
 */
function useRoomPeople(reviewId: Id<"reviews">) {
  const team = useActiveTeam();
  const roster = useQuery(api.review.reviews.people, { organizationId: team.id });
  // The heartbeat names the signed-in person itself; this id only keys the session.
  const present = usePresence(api.team.presence, reviewId, roster?.me ?? "loading");
  if (!roster) return { me: undefined, people: [] as Person[], here: [] as Here[] };
  return { me: roster.me, people: roster.people, here: whoIsHere(present, roster.people) };
}
