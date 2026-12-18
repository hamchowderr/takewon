"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { AudioLines } from "lucide-react";

import { UploadFrame } from "@/components/uploads/upload-media";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { CarouselView } from "./carousel-view";
import { PlatformTag } from "@/components/platform-tag";
import { StarRating } from "./library-media";
import { FileFacts, fileFacts } from "./file-facts";
import { VideoBrief } from "./video-brief";
import { transcriptState, type Work } from "./work-status";
import type { FunctionReturnType } from "convex/server";
import type { RefObject } from "react";
import { BrollUse, ClientFact, Fact, TagEditor } from "./library-item-facts";

export type Tab = "words" | "storyboard" | "thumbnails" | "made" | "runs" | "details";
type Item = NonNullable<FunctionReturnType<typeof api.library.library.get>>;
type Translation = FunctionReturnType<typeof api.review.translations.list>[number];

/**
 * Which tabs a file has. A caption file (SRT, WebVTT, ASS) shows its lines the same way as
 * spoken words; a line opens the video it captions at that moment. Thumbnails have their own
 * tab, a row per version; everything else made from it is under Made from this.
 */
export function itemParts<Child extends { thumbnail: unknown }>(item: {
  kind: string;
  source: string;
  captionFormat: string | null;
  children: Child[];
}) {
  const speaks = item.kind === "video" || item.kind === "audio";
  const captions = item.captionFormat !== null;
  return {
    captions,
    hasWords: speaks || captions,
    hasStoryboard: item.source === "upload" && speaks && !captions,
    thumbnails: item.children.filter((child) => child.thumbnail),
    made: item.children.filter((child) => !child.thumbnail),
  };
}

/** What is being done with the file in the background, each with its own colour. */
export function itemWorks(
  item: Item,
  translations: Translation[],
  open: (tab: Tab, language?: string) => void,
): Work[] {
  const speaks = item.kind === "video" || item.kind === "audio";
  const captions = item.captionFormat !== null;
  const works: Work[] = [];
  if (speaks || captions) works.push({ ...wordsWork(item, captions), onOpen: () => open("words") });
  if (item.source === "upload" && speaks && !captions) {
    works.push({ ...storyboardWork(item), onOpen: () => open("storyboard") });
  }
  for (const one of translations) {
    works.push({
      label: `${one.name} subtitles`,
      state: one.status,
      onOpen: () => open("words", one.language),
    });
  }
  if (item.broll?.looked) {
    works.push({ label: "B-Roll check", state: item.broll.looked, onOpen: () => open("details") });
  }
  return works;
}

/** The transcript, or a caption file's lines. */
function wordsWork(item: Item, captions: boolean): Work {
  const said = transcriptState(item.searchable);
  const label = captions ? "Caption lines" : "Transcript and SRT";
  if (said === "ready" && item.pieces.length === 0) {
    return { label, state: said, note: captions ? "No lines in it" : "Nothing was said" };
  }
  return { label, state: said, note: said === "waiting" ? "Not asked for" : undefined };
}

/** The storyboard drafted from what was said. */
function storyboardWork(item: Item): Work {
  const label = "Storyboard";
  if (transcriptState(item.searchable) !== "ready") {
    return { label, state: "waiting", note: "Waits for the transcript" };
  }
  if (item.storyboardDrafted) return { label, state: "ready" };
  if (item.pieces.length === 0) return { label, state: "waiting", note: "Nothing was said" };
  return { label, state: "working" };
}

/** The file itself: a player for video and audio, a carousel, or a picture of it. */
export function ItemPlayer({
  item,
  url,
  teamId,
  media,
  onTime,
}: {
  item: Item;
  url: string | undefined;
  teamId: string;
  media: RefObject<(HTMLVideoElement & HTMLAudioElement) | null>;
  onTime: (seconds: number) => void;
}) {
  return item.inCarousel ? (
    <CarouselView itemId={item._id} organizationId={teamId} />
  ) : item.kind === "video" ? (
    url ? (
      <video
        ref={media}
        src={url}
        controls
        playsInline
        preload="metadata"
        onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
        className="max-h-[60dvh] w-full rounded-xl bg-black lg:max-h-[calc(100dvh-12rem)]"
        data-testid="library-player"
      />
    ) : (
      <Skeleton className="aspect-video w-full rounded-xl" />
    )
  ) : item.kind === "audio" ? (
    <div className="bg-surface flex aspect-[3/1] w-full flex-col items-center justify-center gap-5 rounded-xl p-6">
      <AudioLines className="text-muted-foreground size-10" aria-hidden="true" />
      {url && (
        <audio
          ref={media}
          src={url}
          controls
          preload="metadata"
          onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
          className="w-full max-w-lg"
          data-testid="library-player"
        />
      )}
    </div>
  ) : (
    <UploadFrame
      kind={item.kind}
      url={url}
      className="max-h-[calc(100dvh-12rem)] min-h-60 rounded-xl [aspect-ratio:auto]"
    />
  );
}

/** The Details tab: one list of names and values, and the video's brief. */
export function DetailsTab({ item, teamId }: { item: Item; teamId: string }) {
  const setRating = useMutation(api.library.library.setRating);
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-sm">
        <ClientFact itemId={item._id} teamId={teamId} client={item.client} />
        <Fact label="Stars">
          <StarRating
            size="md"
            value={item.rating}
            label="Stars"
            onChange={(rating) => void setRating({ itemId: item._id, rating })}
          />
        </Fact>
        <Fact label="Tags">
          <TagEditor itemId={item._id} tags={item.tags} />
        </Fact>
        {item.broll && <BrollUse itemId={item._id} organizationId={teamId} broll={item.broll} />}
        {item.platform && (
          <Fact label="Made for">
            <PlatformTag platform={item.platform} />
          </Fact>
        )}
        {item.made > 0 && (
          <Fact label="Made from this">{item.made === 1 ? "1 file" : `${item.made} files`}</Fact>
        )}
        {item.upload?.sharedBy && <Fact label="Shared by">{item.upload.sharedBy}</Fact>}
        <Fact label="Added">
          {new Date(item._creationTime).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </Fact>
        {item.details && fileFacts(item.details).length > 0 && (
          <Fact label="File">
            <FileFacts details={item.details} inline />
          </Fact>
        )}
      </dl>

      {(item.kind === "video" || item.kind === "audio") && (
        <VideoBrief itemId={item._id} brief={item.brief ?? ""} briefFrom={item.briefFrom ?? null} />
      )}
    </div>
  );
}

/** Asks before deleting the file for good. */
export function DeleteItemDialog({
  item,
  open,
  onOpenChange,
  onDelete,
}: {
  item: Item;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">Delete {item.title}?</DialogTitle>
          <DialogDescription>
            {item.key
              ? "This removes it from your storage and the library for good. It cannot be undone."
              : "This takes it out of the library for good. It cannot be undone."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onDelete}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
