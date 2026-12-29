"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction } from "convex/react";
import { AudioLines, FileIcon, ImageIcon, Video } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

type UploadKind = "video" | "audio" | "image" | "other";

// The backend signs up to this many links per call.
const BATCH = 25;
// Previews are signed for six hours; ask again a little before that.
const FRESH_FOR_MS = 5 * 60 * 60 * 1000;

const KIND_ICONS = { video: Video, audio: AudioLines, image: ImageIcon, other: FileIcon };

/**
 * One upload as a picture: a video shows its opening frame and plays without sound while the
 * pointer is on it, a picture shows itself, a sound or other file shows what it is.
 */
export function UploadFrame({
  kind,
  url,
  hovering = false,
  className,
}: {
  kind: UploadKind;
  url: string | undefined;
  hovering?: boolean;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  // Whether a video has drawn its frame. Until it has (still loading, or a frame the browser
  // cannot draw), the tile shows what the file is instead of a black box.
  const [framed, setFramed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (hovering) {
      // A browser may refuse to play (data saver, no autoplay): the frame stays as it is.
      Promise.resolve()
        .then(() => element.play())
        .catch(() => {});
    } else {
      element.pause();
      if (element.readyState > 0) element.currentTime = 0.1;
    }
  }, [hovering]);

  const Icon = KIND_ICONS[kind];
  const showsMedia = url && !failed && (kind === "video" || kind === "image");

  return (
    <div
      className={cn(
        "bg-muted relative flex aspect-video items-center justify-center overflow-hidden",
        kind === "video" && showsMedia && framed && "bg-black",
        className,
      )}
    >
      {showsMedia && kind === "video" ? (
        <>
          {!framed && <Icon className="text-muted-foreground absolute size-8" aria-hidden="true" />}
          <video
            ref={video}
            // The first frame, not a black one: browsers show the frame at this time.
            src={`${url}#t=0.1`}
            muted
            loop
            playsInline
            preload="metadata"
            onError={() => setFailed(true)}
            onLoadedData={() => setFramed(true)}
            className={cn("size-full object-cover", !framed && "opacity-0")}
            data-testid="upload-frame-video"
          />
        </>
      ) : showsMedia && kind === "image" ? (
        // The file sits in the team's own storage, so there is nothing for Next to resize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          onError={() => setFailed(true)}
          className="size-full object-cover"
          data-testid="upload-frame-image"
        />
      ) : (
        <Icon className="text-muted-foreground size-8" aria-hidden="true" />
      )}
    </div>
  );
}

/** A circle that spins and fills as the file goes up, its percentage in the middle. */
function UploadRing({ percent, size }: { percent: number; size: "sm" | "lg" }) {
  const radius = 26;
  const around = 2 * Math.PI * radius;
  return (
    <span className="relative flex items-center justify-center">
      <svg
        viewBox="0 0 64 64"
        className={cn(
          "animate-spin [animation-duration:1.4s]",
          size === "lg" ? "size-16" : "size-9",
        )}
        aria-hidden="true"
      >
        <circle cx="32" cy="32" r={radius} fill="none" strokeWidth="5" className="stroke-border" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-300 ease-out"
          strokeDasharray={around}
          // Never a bare dot at 0%, so it always reads as spinning.
          strokeDashoffset={around * (1 - Math.max(percent, 8) / 100)}
        />
      </svg>
      <span
        className={cn(
          "absolute font-medium tabular-nums",
          size === "lg" ? "text-sm" : "text-[0.625rem]",
        )}
      >
        {percent}%
      </span>
    </span>
  );
}

const clamp = (percent: number) => Math.min(100, Math.max(0, Math.round(percent)));

function progressProps(name: string, percent: number) {
  return {
    role: "progressbar",
    "aria-label": `Uploading ${name}`,
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": percent,
  } as const;
}

/**
 * A file on its way up, in the spot its tile will take: a skeleton of the tile with the
 * spinning circle and percentage, and the file's name underneath.
 */
export function UploadingCard({ name, percent }: { name: string; percent: number }) {
  const done = clamp(percent);
  return (
    <div className="flex flex-col gap-2.5" data-uploading>
      <div
        {...progressProps(name, done)}
        className="bg-muted relative flex aspect-video items-center justify-center overflow-hidden rounded-xl"
      >
        <Skeleton
          className="bg-muted-foreground/5 absolute inset-0 rounded-none"
          aria-hidden="true"
        />
        <UploadRing percent={done} size="lg" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-muted-foreground truncate text-sm font-medium">{name}</p>
        <Skeleton className="h-3 w-2/5 rounded" aria-hidden="true" />
      </div>
    </div>
  );
}

/** The same, as a row of the list: a skeleton frame with the circle, the name, empty cells. */
export function UploadingRow({ name, percent }: { name: string; percent: number }) {
  const done = clamp(percent);
  return (
    <TableRow data-uploading>
      <TableCell className="py-1.5">
        <div
          {...progressProps(name, done)}
          className="bg-muted flex aspect-video w-24 items-center justify-center rounded-md"
        >
          <UploadRing percent={done} size="sm" />
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground w-1/3 max-w-0 truncate font-medium">
        {name}
      </TableCell>
      {Array.from({ length: 6 }, (_, cell) => (
        <TableCell key={cell}>
          <Skeleton className="h-3 w-12 rounded" aria-hidden="true" />
        </TableCell>
      ))}
      <TableCell />
    </TableRow>
  );
}
