"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { fileNameOf, isVideoUrl } from "@/components/jobs/media-preview";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { stepTitle } from "@/lib/catalog";
import { errorMessage } from "@/lib/format";

import { ClipWorkspace } from "./clip-workspace";
import type { Person } from "./person";
import { type Typist, useTypingSignal } from "./typing";
import { useUndoableDelete } from "./undo-delete";

type Review = NonNullable<ReturnType<typeof useQuery<typeof api.review.reviews.get>>>;
type Clip = Review["clips"][number];

const finishedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Picks one of the team's recent result files as the clip's next version. */
function AddVersion({ clip, organizationId }: { clip: Clip; organizationId: string }) {
  const [open, setOpen] = useState(false);
  const groups = useQuery(api.automations.jobs.outputs, open ? { organizationId } : "skip");
  const addVersion = useMutation(api.review.reviews.addVersion);
  // Each file once, newest first, leaving out the ones this clip already has.
  const seen = new Set(clip.versions.map((version) => version.url));
  const files: { url: string; name: string; step: string; finishedAt: number | null }[] = [];
  for (const group of groups ?? []) {
    for (const url of group.urls) {
      // A clip's new version is a video: caption files, pictures and sound are left out.
      if (seen.has(url) || !isVideoUrl(url)) continue;
      seen.add(url);
      files.push({
        url,
        name: group.names?.[url] ?? fileNameOf(url),
        step: group.stepName ?? stepTitle(group.stepId),
        finishedAt: group.finishedAt,
      });
    }
  }

  async function pick(url: string) {
    try {
      await addVersion({ clipId: clip._id, url });
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error, "The new version could not be added."));
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-zinc-300 hover:text-white"
          data-tour-step-id="tour-review-version"
        >
          <Plus />
          New version
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a new version</DialogTitle>
          <DialogDescription>
            Pick the changed file from your recent outputs. The earlier version and its comments
            stay, so the team can compare.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-2 max-h-80 overflow-y-auto">
          {groups === undefined ? (
            <Skeleton className="mx-2 h-24" />
          ) : files.length === 0 ? (
            <p className="text-muted-foreground px-2 text-sm">
              No other files yet. A new version shows up here as soon as a step makes one.
            </p>
          ) : (
            <ul className="flex flex-col">
              {files.map((file) => (
                <li key={file.url}>
                  <button
                    type="button"
                    onClick={() => void pick(file.url)}
                    className="hover:bg-accent focus-visible:bg-accent flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-2 text-left outline-none"
                  >
                    <span className="max-w-full truncate text-sm font-medium">{file.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {file.step}
                      {file.finishedAt ? ` · ${finishedAt.format(file.finishedAt)}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One clip at one version, with the team's comments, resolving and the agent. */
export function TeamClip({
  review,
  clip,
  index,
  version,
  people,
  onVersion,
  focus = null,
  highlight = null,
  onFocused,
  typing = [],
}: {
  review: Review;
  clip: Clip;
  index: number;
  version: number;
  people: Person[];
  onVersion: (version: number) => void;
  /** A comment to open at, such as one a notification links to. */
  focus?: string | null;
  /** The thread marked when the room was opened at a comment. */
  highlight?: string | null;
  onFocused?: (threadId: string | null) => void;
  /** Others writing on this clip and version right now. */
  typing?: Typist[];
}) {
  const all = useQuery(api.review.reviews.comments, { clipId: clip._id });
  const comment = useMutation(api.review.reviews.comment);
  const resolve = useMutation(api.review.reviews.resolve);
  const removeComment = useMutation(api.review.reviews.removeComment);
  const undoable = useUndoableDelete(
    (id) => removeComment({ commentId: id as Id<"reviewComments"> }),
    (error) => toast.error(errorMessage(error, "The comment could not be deleted.")),
  );
  const askAgentAgain = useMutation(api.review.reviews.askAgentAgain);
  const sayTyping = useMutation(api.team.presence.typing);
  const signal = useTypingSignal(
    (place) => void sayTyping({ roomId: review._id, typing: place }).catch(() => {}),
  );

  return (
    <ClipWorkspace
      clip={clip}
      version={version}
      onVersion={onVersion}
      comments={all}
      hidden={undoable.hidden}
      label={`Clip ${index + 1} of ${review.clips.length} · `}
      actions={<AddVersion clip={clip} organizationId={review.organizationId} />}
      people={people}
      typing={typing}
      onTyping={(threadId, active) => signal({ clipId: clip._id, version, threadId }, active)}
      save={(entry) => comment({ clipId: clip._id, ...entry })}
      onDelete={(id) => undoable.deleteComment(id)}
      onResolve={(id, resolved) =>
        void resolve({ commentId: id as Id<"reviewComments">, resolved }).catch((error) =>
          toast.error(errorMessage(error, "That could not be saved.")),
        )
      }
      onAskAgain={(id) =>
        void askAgentAgain({ commentId: id as Id<"reviewComments"> }).catch((error) =>
          toast.error(errorMessage(error, "The agent could not be asked again.")),
        )
      }
      focus={focus}
      highlight={highlight}
      onFocused={onFocused}
    />
  );
}
