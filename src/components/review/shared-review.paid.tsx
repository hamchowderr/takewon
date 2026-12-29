"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowLeft, Check, Undo2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { type Agency, AgencyMark, brandStyle } from "@/components/portal.paid/agency-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useNarrow } from "@/hooks/use-narrow";
import { cn } from "@/lib/utils";

import { useUndoableDelete } from "./undo-delete";
import { ClipList, type Here, HereNow } from "./review-room";
import { ClipWorkspace } from "./clip-workspace";
import { type Typist, useTypingSignal } from "./typing";
import { readStored, writeStored } from "@/lib/stored";

type Room = NonNullable<ReturnType<typeof useQuery<typeof api.paid.sharedReview.room>>>;
type Clip = Room["clips"][number];

// Who the client is, kept in their browser: a random id, so they can delete what they
// wrote, and the name they gave. Nothing here signs them in to anything.
const KEY = "share-guest";
type Guest = { id: string; name: string };

const listeners = new Set<() => void>();
let cached: { raw: string | null; guest: Guest | null } = { raw: null, guest: null };

function readGuest(): Guest | null {
  let raw: string | null = null;
  try {
    raw = readStored(KEY);
  } catch {
    raw = null;
  }
  if (raw === cached.raw) return cached.guest;
  let guest: Guest | null = null;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Guest>) : null;
    if (parsed && typeof parsed.id === "string" && typeof parsed.name === "string") {
      guest = { id: parsed.id, name: parsed.name };
    }
  } catch {
    guest = null;
  }
  cached = { raw, guest };
  return guest;
}

// When storage is blocked, the name lives for this visit only.
let fallback: Guest | null = null;

function saveGuest(name: string) {
  const guest = { id: readGuest()?.id ?? fallback?.id ?? crypto.randomUUID(), name };
  try {
    writeStored(KEY, JSON.stringify(guest));
  } catch {
    fallback = guest;
  }
  for (const listener of listeners) listener();
}

function useGuest(): Guest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => readGuest() ?? fallback,
    () => null,
  );
}

/** Keeps the client in the review's room while the page is open, and lists who else is. */
function useGuestPresence(token: string, guest: Guest | null): Here[] {
  const heartbeat = useMutation(api.paid.sharedPresence.heartbeat);
  const disconnect = useMutation(api.paid.sharedPresence.disconnect);
  const [roomToken, setRoomToken] = useState<string | null>(null);
  const guestId = guest?.id;
  const name = guest?.name;

  useEffect(() => {
    if (!guestId || !name) return;
    const sessionId = crypto.randomUUID();
    let session: string | null = null;
    let stopped = false;
    const beat = () =>
      heartbeat({ token, guestId, name, sessionId, interval: 10_000 })
        .then((tokens) => {
          if (stopped) return;
          session = tokens.sessionToken;
          setRoomToken(tokens.roomToken);
        })
        .catch(() => {});
    void beat();
    const timer = setInterval(() => void beat(), 10_000);
    return () => {
      stopped = true;
      clearInterval(timer);
      if (session) void disconnect({ sessionToken: session }).catch(() => {});
    };
  }, [token, guestId, name, heartbeat, disconnect]);

  const here = useQuery(
    api.paid.sharedPresence.here,
    guestId && roomToken ? { token, guestId, roomToken } : "skip",
  );
  return here ?? [];
}

/** The team's mark, its uploaded logo asked for with the share link's secret. */
function RoomMark({ token, agency, small }: { token: string; agency: Agency; small?: boolean }) {
  const logoLink = useAction(api.paid.sharedReview.logoLink);
  return <AgencyMark agency={agency} small={small} getLink={() => logoLink({ token })} />;
}

function NameForm({
  token,
  teamName,
  brand,
}: {
  token: string;
  teamName: string | null;
  brand: { logo: string | null; color: string | null };
}) {
  const [name, setName] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (clean) saveGuest(clean.slice(0, 60));
  }
  return (
    <form
      onSubmit={submit}
      className="bg-card mx-auto mt-[12svh] flex w-full max-w-sm flex-col gap-4 rounded-xl border p-6"
    >
      {teamName && (
        <div style={brandStyle(brand.color)}>
          <RoomMark token={token} agency={{ name: teamName, ...brand }} />
        </div>
      )}
      <div className="grid gap-1">
        <h1 className="text-lg font-semibold">Before you start</h1>
        <p className="text-muted-foreground text-sm">
          {teamName ? `${teamName} will` : "The team will"} see this name beside your comments.
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="guest-name">Your name</Label>
        <Input
          id="guest-name"
          autoFocus
          autoComplete="name"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={!name.trim()}>
        Continue
      </Button>
    </form>
  );
}

function Workspace({
  token,
  guest,
  clip,
  index,
  count,
  version,
  onVersion,
  typing,
}: {
  token: string;
  guest: Guest;
  clip: Clip;
  index: number;
  count: number;
  version: number;
  onVersion: (version: number) => void;
  typing: Typist[];
}) {
  const all = useQuery(api.paid.sharedReview.comments, {
    token,
    clipId: clip._id,
    guestId: guest.id,
  });
  const comment = useMutation(api.paid.sharedReview.comment);
  const removeComment = useMutation(api.paid.sharedReview.removeComment);
  const undoable = useUndoableDelete(
    (id) => removeComment({ token, guestId: guest.id, commentId: id as Id<"reviewComments"> }),
    (error) => toast.error(errorMessage(error, "The comment could not be deleted.")),
  );
  const sayTyping = useMutation(api.paid.sharedPresence.typing);
  const signal = useTypingSignal(
    (place) =>
      void sayTyping({ token, guestId: guest.id, name: guest.name, typing: place }).catch(() => {}),
  );

  return (
    <ClipWorkspace
      guest
      clip={clip}
      version={version}
      onVersion={onVersion}
      comments={all}
      hidden={undoable.hidden}
      label={count > 1 ? `Clip ${index + 1} of ${count} · ` : undefined}
      people={[]}
      typing={typing}
      onTyping={(threadId, active) => signal({ clipId: clip._id, version, threadId }, active)}
      save={(entry) =>
        comment({ token, guestId: guest.id, name: guest.name, clipId: clip._id, ...entry })
      }
      onDelete={(id) => undoable.deleteComment(id)}
    />
  );
}

/** Once it is decided, the guest sees who decided what instead of the buttons. */
function DecidedBadge({ approved, by }: { approved: boolean; by: string | null }) {
  const team = approved ? "Approved by the team" : "The team is making changes";
  const client = approved ? `Approved by ${by}` : `${by} asked for changes`;
  return (
    <Badge variant={approved ? "default" : "destructive"}>
      {approved ? <Check /> : <Undo2 />}
      {by ? client : team}
    </Badge>
  );
}

/** Sends the guest's verdict, saying when it could not be sent. */
function useSay(token: string, guest: Guest) {
  const give = useMutation(api.paid.sharedReview.verdict);
  const [busy, setBusy] = useState(false);
  async function say(approved: boolean) {
    setBusy(true);
    try {
      await give({ token, guestId: guest.id, name: guest.name, approved });
    } catch (error) {
      toast.error(errorMessage(error, "That could not be sent."));
    } finally {
      setBusy(false);
    }
  }
  return { busy, say };
}

type Given = Room["verdict"];

function VerdictButton({
  approve,
  verdict,
  narrow,
  busy,
  onSay,
}: {
  approve: boolean;
  verdict: Given;
  narrow: boolean;
  busy: boolean;
  onSay: (approved: boolean) => void;
}) {
  // The button for what was already given is quieter; the other stays as it was.
  const given = verdict ? verdict.approved === approve : false;
  const plain = approve ? "default" : "outline";
  return (
    <Button
      variant={given ? "secondary" : plain}
      size={narrow ? "lg" : "sm"}
      className={cn(narrow && "h-11")}
      disabled={busy}
      aria-pressed={given}
      onClick={() => onSay(approve)}
    >
      {approve ? <Check /> : <Undo2 />}
      {approve ? "Approve" : "Ask for changes"}
    </Button>
  );
}

function Verdict({
  token,
  guest,
  room,
  narrow = false,
}: {
  token: string;
  guest: Guest;
  room: Room;
  /** On a phone: two big buttons side by side along the bottom. */
  narrow?: boolean;
}) {
  const { busy, say } = useSay(token, guest);
  if (room.status !== "open") {
    const by = room.decidedByClient && room.verdict ? room.verdict.name : null;
    return <DecidedBadge approved={room.status === "approved"} by={by} />;
  }
  if (!room.allowVerdict) return null;
  const verdict = room.verdict;
  const button = { verdict, narrow, busy, onSay: (approved: boolean) => void say(approved) };
  return (
    <div className={cn("flex flex-wrap items-center gap-2", narrow && "grid grid-cols-2")}>
      {verdict && (
        <span
          role="status"
          className={cn("text-muted-foreground text-sm", narrow && "col-span-2 text-xs")}
        >
          {verdict.name} {verdict.approved ? "approved" : "asked for changes"}
        </span>
      )}
      <VerdictButton approve={false} {...button} />
      <VerdictButton approve {...button} />
    </div>
  );
}

/** A review as a client sees it through its share link, with no account. */
export function SharedReview({ token, backHref }: { token: string; backHref?: string }) {
  const room = useQuery(api.paid.sharedReview.room, { token });
  const ended = useQuery(api.paid.sharedReview.ended, room === null ? { token } : "skip");
  const guest = useGuest();
  const here = useGuestPresence(token, guest);
  const [clipId, setClipId] = useState<Id<"reviewClips"> | null>(null);
  const [versions, setVersions] = useState<Record<string, number>>({});
  const narrow = useNarrow();

  if (room === undefined) return <Skeleton className="m-4 h-[70svh] rounded-xl" />;
  if (room === null || room.clips.length === 0) {
    return (
      <div className="mx-auto mt-[12svh] flex max-w-sm flex-col gap-2 rounded-xl border p-6">
        <h1 className="text-lg font-semibold">
          {ended === "approved" ? "This review is approved" : "This review is no longer shared"}
        </h1>
        <p className="text-muted-foreground text-sm">
          {ended === "approved"
            ? "The team has approved it, so the link is closed. Ask the person who sent it if you need to see it again."
            : ended === "expired"
              ? "Review links stop working after 30 days. Ask the person who sent it to renew it, and open this same link again."
              : "The link was switched off or the review was removed. Ask the person who sent it for a new one."}
        </p>
      </div>
    );
  }
  if (!guest) return <NameForm token={token} teamName={room.teamName} brand={room.brand} />;

  const index = Math.max(
    0,
    room.clips.findIndex((clip) => clip._id === clipId),
  );
  const clip = room.clips[index];
  const version = Math.min(versions[clip._id] ?? clip.versions.length, clip.versions.length);

  // A deciding client on a phone gets the buttons along the bottom, in their own room.
  const bottomVerdict = narrow && room.status === "open" && room.allowVerdict;

  return (
    // The whole window, so on a phone the room scrolls inside it and the decision stays put
    // under the thumb, without covering anything.
    <div
      style={brandStyle(room.brand.color)}
      className="flex h-dvh flex-col gap-3 p-3 sm:p-4 lg:h-svh lg:min-h-[36rem]"
    >
      <div
        aria-hidden="true"
        className="-mx-3 -mt-3 h-1 shrink-0 bg-[var(--brand,var(--primary))] sm:-mx-4 sm:-mt-4"
      />
      <div
        data-room-scroll
        className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 max-lg:space-y-3 sm:-mx-4 sm:px-4 lg:contents"
      >
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {backHref && (
            <Button asChild variant="ghost" size="icon" className="-mr-2">
              <Link href={backHref}>
                <ArrowLeft />
                <span className="sr-only">Back to the project</span>
              </Link>
            </Button>
          )}
          {room.teamName && (
            <RoomMark token={token} agency={{ name: room.teamName, ...room.brand }} small />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-medium">{room.title}</h1>
          </div>
          <div className={cn("flex items-center gap-x-4 gap-y-2", narrow && "basis-full")}>
            <HereNow here={here} me={`guest:${guest.id}`} />
            <span className="text-muted-foreground text-sm">Reviewing as {guest.name}</span>
          </div>
          {!bottomVerdict && <Verdict token={token} guest={guest} room={room} />}
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          {room.clips.length > 1 && (
            <ClipList clips={room.clips} selected={clip._id} onSelect={setClipId} />
          )}
          <Workspace
            key={`${clip._id}:${version}`}
            token={token}
            guest={guest}
            clip={clip}
            index={index}
            count={room.clips.length}
            version={version}
            onVersion={(next) => setVersions((current) => ({ ...current, [clip._id]: next }))}
            typing={here
              .filter(
                (person) =>
                  person.id !== `guest:${guest.id}` &&
                  person.typing?.clipId === clip._id &&
                  person.typing.version === version,
              )
              .map((person) => ({
                id: person.id,
                name: person.name,
                threadId: person.typing!.threadId,
              }))}
          />
        </div>
      </div>
      {bottomVerdict && (
        <div data-decision-bar className="pb-[env(safe-area-inset-bottom)]">
          <Verdict token={token} guest={guest} room={room} narrow />
        </div>
      )}
    </div>
  );
}
