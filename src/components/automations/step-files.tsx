"use client";

import { ChevronRight, FileText, Music, Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { MediaPreview, useFileName, useFilePlatform } from "@/components/jobs/media-preview";
import { PlatformTag } from "@/components/platform-tag";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** How many files a step shows before pointing to Files for the rest. */
const FILES_SHOWN = 8;

const VIDEO = /\.(mp4|mov|webm|mkv|m4v)(\?|$)/i;
const AUDIO = /\.(mp3|wav|m4a|aac|ogg|flac)(\?|$)/i;
const IMAGE = /\.(png|jpe?g|gif|webp|avif)(\?|$)/i;

/** A small picture of one file a step made. Choosing it plays the file in a larger view. */
function FileTile({ url, onOpen }: { url: string; onOpen: () => void }) {
  const name = useFileName()(url);
  const platform = useFilePlatform()(url);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group hover:bg-muted focus-visible:ring-ring/50 flex w-full flex-col overflow-hidden rounded-lg bg-background text-left shadow-xs outline-none focus-visible:ring-[3px]"
      >
        <span className="bg-muted relative grid aspect-video place-items-center overflow-hidden">
          {VIDEO.test(url) ? (
            <>
              <video
                src={`${url}#t=0.5`}
                preload="metadata"
                muted
                playsInline
                tabIndex={-1}
                className="pointer-events-none absolute inset-0 size-full bg-black object-cover"
              />
              <span className="relative grid size-8 place-items-center rounded-full bg-black/55 text-white transition-transform group-hover:scale-110">
                <Play className="size-3.5 fill-current" aria-hidden="true" />
              </span>
            </>
          ) : IMAGE.test(url) ? (
            // Result files live on the customer's own storage, so the domain is not known ahead of time.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={url}
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover"
            />
          ) : AUDIO.test(url) ? (
            <Music className="text-muted-foreground size-5" aria-hidden="true" />
          ) : (
            <FileText className="text-muted-foreground size-5" aria-hidden="true" />
          )}
        </span>
        <span className="truncate px-2 pt-1.5 text-xs font-medium" title={name}>
          {name}
        </span>
        {platform ? (
          <PlatformTag platform={platform} className="mx-2 mb-1.5 mt-1 self-start" />
        ) : (
          <span className="pb-1.5" />
        )}
      </button>
    </li>
  );
}

/** What a step found out, as labelled lines. Nothing when it found out nothing. */
export function StepFacts({ facts }: { facts: { label: string; value: string }[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="bg-muted/40 grid gap-x-6 gap-y-2 rounded-lg px-3 py-2.5 text-sm sm:grid-cols-[max-content_1fr]">
      {facts.map((fact) => (
        <div key={fact.label} className="contents">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 break-words">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The files a step made, as small tiles. Choosing one plays it larger. Past a handful,
 * the rest are left to the Files page.
 */
export function StepFiles({
  label,
  files,
  className,
}: {
  label: string;
  files: string[];
  className?: string;
}) {
  const [playing, setPlaying] = useState<string | null>(null);
  const nameOf = useFileName();
  if (files.length === 0) return null;
  return (
    <>
      <ul
        aria-label={label}
        className={cn(
          "grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]",
          className,
        )}
      >
        {files.slice(0, FILES_SHOWN).map((url, at) => (
          <FileTile key={`${at}-${url}`} url={url} onOpen={() => setPlaying(url)} />
        ))}
      </ul>
      {files.length > FILES_SHOWN && (
        <p className="text-muted-foreground text-sm">
          And {files.length - FILES_SHOWN} more in{" "}
          <Link href="/library?tab=made" className="underline underline-offset-4">
            Library
          </Link>
          .
        </p>
      )}
      <Dialog open={playing !== null} onOpenChange={(open) => !open && setPlaying(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogTitle className="truncate pr-8 text-sm">
            {playing ? nameOf(playing) : ""}
          </DialogTitle>
          {playing && <MediaPreview url={playing} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Files a step handed on to the next step, folded away: they are on their way to the
 * finished files further down, not files anyone takes. Opened on request.
 */
export function HandedOnFiles({ label, files }: { label: string; files: string[] }) {
  const [open, setOpen] = useState(false);
  if (files.length === 0) return null;
  const count = files.length === 1 ? "the file" : `the ${files.length} files`;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs">
        <ChevronRight
          className={cn("size-3.5 transition-transform", open && "rotate-90")}
          aria-hidden="true"
        />
        {open ? `Hide ${count} it handed on` : `Show ${count} it handed on`}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">
        <StepFiles label={label} files={files} />
      </CollapsibleContent>
    </Collapsible>
  );
}
