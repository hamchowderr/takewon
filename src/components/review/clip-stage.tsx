"use client";

import { formatMoment, momentPercent } from "@takewon/review-core";
import { ArrowLeft, ArrowRight, Keyboard, Pause, Play } from "lucide-react";
import { Fragment, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { DrawingLayer, type StageDrawing } from "./frame-drawing";
import { Face } from "./person";
import { keyBelongsElsewhere, PLAYER_KEYS, playerAction } from "./player-keys";

/** Arrow keys show as icons, so a screen reader hears their names. */
const ARROW_NAMES: Record<string, string | undefined> = { "←": "Left arrow", "→": "Right arrow" };

/** The comment box for the moment on screen, which C goes to. */
const COMMENT_BOX = 'section[aria-label="Comments"] textarea[aria-label^="Comment"]';

const IMAGE = /\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i;

/** A still picture has no timeline; everything else is played. */
export function isStill(url: string): boolean {
  return IMAGE.test(url);
}

export type Mark = {
  id: string;
  time: number;
  authorId: string;
  authorName: string;
  resolved: boolean;
};

/**
 * The clip itself with its own play button and timeline. Faces on the timeline are
 * comments: pressing one jumps there and opens its thread.
 *
 * Inside a `stage-row` on a wide screen the stage takes the row beside the comments, which
 * keep a fixed width (see globals.css).
 */
export function ClipStage({
  url,
  video,
  time,
  duration,
  playing,
  marks,
  activeMark,
  header,
  onTime,
  onDuration,
  onPlaying,
  onSeek,
  onMark,
  drawing = null,
  footer,
}: {
  url: string;
  video: RefObject<HTMLVideoElement | null>;
  time: number;
  duration: number;
  playing: boolean;
  marks: Mark[];
  activeMark: string | null;
  header: ReactNode;
  onTime: (seconds: number) => void;
  onDuration: (seconds: number) => void;
  onPlaying: (playing: boolean) => void;
  onSeek: (seconds: number) => void;
  onMark: (mark: Mark) => void;
  /** Marks over the picture: a saved drawing, or one being made. */
  drawing?: StageDrawing | null;
  /** Under the timeline, such as the tools for marking the frame. */
  footer?: ReactNode;
}) {
  const still = isStill(url);
  const picture = useRef<HTMLImageElement>(null);
  const area = useRef<HTMLDivElement>(null);
  // Where the picture sits inside its area, so a drawing lines up with it exactly.
  const [frame, setFrame] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>();

  useEffect(() => {
    const media = still ? picture.current : video.current;
    if (!media || !area.current || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setFrame(
        media.offsetWidth > 0
          ? {
              left: media.offsetLeft,
              top: media.offsetTop,
              width: media.offsetWidth,
              height: media.offsetHeight,
            }
          : undefined,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(media);
    observer.observe(area.current);
    media.addEventListener("loadedmetadata", measure);
    media.addEventListener("load", measure);
    return () => {
      observer.disconnect();
      media.removeEventListener("loadedmetadata", measure);
      media.removeEventListener("load", measure);
    };
  }, [still, url, video]);

  const editing = drawing?.editing ?? null;

  function toggle() {
    const player = video.current;
    if (!player) return;
    if (player.paused) void player.play().catch(() => {});
    else player.pause();
  }

  const [helpOpen, setHelpOpen] = useState(false);
  const keys = useRef({ toggle, onSeek });
  useEffect(() => {
    keys.current = { toggle, onSeek };
  });

  useEffect(() => {
    if (still) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const action = playerAction(event.key, event.shiftKey);
      if (!action || keyBelongsElsewhere(event.target, event.key)) return;
      const player = video.current;
      if (!player) return;
      event.preventDefault();
      if (action.kind === "toggle") keys.current.toggle();
      else if (action.kind === "help") setHelpOpen(true);
      else if (action.kind === "comment") {
        player.pause();
        document.querySelector<HTMLTextAreaElement>(COMMENT_BOX)?.focus();
      } else {
        // A frame step stops the clip on that frame; a jump keeps it playing.
        if (Math.abs(action.seconds) < 1) player.pause();
        const end = Number.isFinite(player.duration) ? player.duration : Infinity;
        keys.current.onSeek(Math.min(end, Math.max(0, player.currentTime + action.seconds)));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [still, video]);

  return (
    <section
      aria-label="Clip"
      data-tour-step-id="tour-review-clip"
      data-stage=""
      className="dark flex min-h-80 min-w-0 flex-col overflow-hidden rounded-xl bg-zinc-950 text-zinc-50"
    >
      <div className="flex min-h-12 flex-wrap items-center gap-2 px-4 py-2">{header}</div>

      <div ref={area} className="relative flex min-h-0 flex-1 items-center justify-center px-4">
        {still ? (
          // The file sits in the team's own storage, so there is nothing for Next to resize.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={picture}
            src={url}
            alt=""
            className="max-h-full max-w-full rounded-md object-contain max-lg:max-h-[50dvh] lg:h-full lg:w-auto"
          />
        ) : (
          <video
            ref={video}
            src={url}
            playsInline
            preload="metadata"
            onClick={toggle}
            onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
            onSeeked={(event) => onTime(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => onDuration(event.currentTarget.duration)}
            onDurationChange={(event) => onDuration(event.currentTarget.duration)}
            onPlay={() => onPlaying(true)}
            onPause={() => onPlaying(false)}
            className="max-h-full max-w-full cursor-pointer rounded-md bg-black object-contain max-lg:max-h-[50dvh] lg:h-full lg:w-auto"
          />
        )}
        {drawing && (
          <div
            className={cn("absolute", !frame && "inset-0")}
            style={frame ? { ...frame } : undefined}
          >
            <DrawingLayer
              shapes={drawing.shapes}
              tool={editing?.tool}
              color={editing?.color}
              onAdd={editing?.onAdd}
            />
          </div>
        )}
      </div>

      {!still && (
        <div className="flex items-center gap-3 px-4 pt-7 pb-4">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? "Pause" : "Play"}
                aria-keyshortcuts="Space K"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white pointer-coarse:size-11 text-zinc-950 outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-white/50 active:scale-95"
              >
                {playing ? (
                  <Pause className="size-4 fill-current" />
                ) : (
                  <Play className="size-4 translate-x-px fill-current" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {playing ? "Pause" : "Play"} <Kbd>Space</Kbd>
            </TooltipContent>
          </Tooltip>

          {/* A finger needs a taller strip to land on than a pointer does. */}
          <div className="relative h-5 min-w-0 flex-1 pointer-coarse:h-10">
            <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-white"
                style={{ width: `${momentPercent(time, duration)}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Position in the clip"
              aria-valuetext={`${formatMoment(time)} of ${formatMoment(duration)}`}
              min={0}
              max={duration > 0 ? duration : 0}
              step={0.05}
              value={Math.min(time, duration > 0 ? duration : 0)}
              onChange={(event) => onSeek(Number(event.target.value))}
              className="peer absolute inset-0 w-full cursor-pointer opacity-0"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white peer-focus-visible:ring-3 peer-focus-visible:ring-white/60"
              style={{ left: `${momentPercent(time, duration)}%` }}
            />
            {duration > 0 &&
              marks.map((mark) => (
                <button
                  key={mark.id}
                  type="button"
                  onClick={() => onMark(mark)}
                  aria-label={`${mark.authorName}'s comment at ${formatMoment(mark.time)}`}
                  className={cn(
                    "absolute -top-6 -translate-x-1/2 rounded-full outline-none transition-transform before:absolute before:-inset-1.5 hover:z-10 hover:scale-110 focus-visible:ring-3 focus-visible:ring-white/60 motion-reduce:hover:scale-100 pointer-coarse:before:-inset-3",
                    mark.resolved && "opacity-45",
                    activeMark === mark.id && "z-10 scale-110 ring-2 ring-white",
                  )}
                  style={{ left: `${momentPercent(mark.time, duration)}%` }}
                >
                  <Face
                    id={mark.authorId}
                    name={mark.authorName}
                    className="size-5 text-[0.5rem]"
                  />
                </button>
              ))}
          </div>

          <span className="shrink-0 font-mono text-xs text-zinc-300 tabular-nums">
            {formatMoment(time)} / {formatMoment(duration)}
          </span>

          {/* A phone has no keyboard, so the list only shows where one is likely. */}
          <Popover open={helpOpen} onOpenChange={setHelpOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Keyboard shortcuts"
                aria-keyshortcuts="?"
                className="-mx-1 flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none hover:bg-white/10 hover:text-zinc-50 focus-visible:ring-3 focus-visible:ring-white/50 pointer-coarse:hidden"
              >
                <Keyboard className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-auto">
              <p className="font-medium">Keyboard shortcuts</p>
              <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
                {PLAYER_KEYS.map((entry) => (
                  <Fragment key={entry.does}>
                    <dt>
                      <KbdGroup>
                        {entry.keys.map((key) => (
                          <Kbd key={key} aria-label={ARROW_NAMES[key]}>
                            {key === "←" ? <ArrowLeft /> : key === "→" ? <ArrowRight /> : key}
                          </Kbd>
                        ))}
                      </KbdGroup>
                    </dt>
                    <dd className="text-muted-foreground">{entry.does}</dd>
                  </Fragment>
                ))}
              </dl>
            </PopoverContent>
          </Popover>
        </div>
      )}
      {footer}
      {still && !footer && <div className="h-4" />}
    </section>
  );
}
