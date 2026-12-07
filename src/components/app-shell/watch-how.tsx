"use client";

import { ChevronDown, CirclePlay, Compass, Play, X } from "lucide-react";
import type { MediaController } from "media-chrome";
import { MediaFullscreenButton } from "media-chrome/react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { type CSSProperties, useEffect, useId, useRef } from "react";

import type { TourId } from "@/components/tours/page-tour";
import {
  VideoPlayer,
  VideoPlayerContent,
  VideoPlayerControlBar,
  VideoPlayerMuteButton,
  VideoPlayerPlayButton,
  VideoPlayerSeekBackwardButton,
  VideoPlayerSeekForwardButton,
  VideoPlayerTimeDisplay,
  VideoPlayerTimeRange,
  VideoPlayerVolumeRange,
} from "@/components/kibo-ui/video-player";
import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTour } from "@/components/ui/tour";
import { cn } from "@/lib/utils";
import { type Explainer, lengthOf, videosFor, videoUrl } from "@/lib/watch-how";

/**
 * The one place to learn a page, in the bar along the top: "Watch How" opens the page's
 * video in a player over the page, "Take The Tour" walks through it. A page with both gets one button that opens a
 * short menu of the two, so no page ever shows two of these. Left out on a page with
 * neither.
 */
export function WatchHowButton({
  pathname,
  open,
  onToggle,
  tourId = null,
}: {
  pathname: string;
  open: boolean;
  onToggle: () => void;
  /** The page's own tour, when it has one. */
  tourId?: TourId | null;
}) {
  const tour = useTour();
  const hasVideo = videosFor(pathname).length > 0;
  const hasTour = tourId !== null && tour !== null;
  if (!hasVideo && !hasTour) return null;
  const startTour = () => {
    if (tourId && tour) tour.start(tourId);
  };
  if (!hasVideo) {
    return (
      <Button variant="ghost" size="sm" onClick={startTour}>
        <Compass aria-hidden="true" />
        Take The Tour
      </Button>
    );
  }
  if (!hasTour) {
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        onClick={onToggle}
        className={cn(open && "bg-accent")}
      >
        <CirclePlay aria-hidden="true" />
        Watch How
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn(open && "bg-accent")}>
          <CirclePlay aria-hidden="true" />
          Watch How
          <ChevronDown className="text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem onSelect={onToggle}>
          <CirclePlay aria-hidden="true" />
          Play The Video
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={startTour}>
          <Compass aria-hidden="true" />
          Take The Tour
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The page's video, in a player in the middle of the screen over a dimmed page, the way
 * video platforms and other apps open a video someone clicks. The video is as large as the
 * window allows at 16:9. A page with more than one video lists them beside it (under it on
 * a phone), and picking one plays it. Escape, the close button or a click on the dimmed
 * page closes it, and the video stops with it.
 */
export function WatchHowDialog({
  pathname,
  open,
  playing,
  onPlay,
  onClose,
}: {
  pathname: string;
  open: boolean;
  playing: string | null;
  onPlay: (slug: string) => void;
  onClose: () => void;
}) {
  const videos = videosFor(pathname);
  if (videos.length === 0) return null;
  const current = videos.find((video) => video.slug === playing) ?? videos[0];
  const several = videos.length > 1;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPortal>
        <DialogOverlay className="bg-black/70 supports-backdrop-filter:backdrop-blur-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          // The dialog itself takes focus, so the close button shows no ring until someone tabs.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          className={cn(
            "bg-popover text-popover-foreground fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[calc(100vw-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl p-3 shadow-2xl outline-none sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100vw-4rem)] sm:gap-4 sm:p-5",
            "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 duration-150",
            several ? "max-w-[76rem]" : "max-w-[64rem]",
          )}
        >
          <div className="flex items-center gap-3">
            <DialogPrimitive.Title className="truncate text-base font-medium">
              {current.title}
            </DialogPrimitive.Title>
            <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
              {lengthOf(current.seconds)}
            </span>
            <DialogPrimitive.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto size-8 shrink-0"
                aria-label="Close the video"
              >
                <X aria-hidden="true" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div
            className={cn(
              "grid min-h-0 gap-4",
              several && "lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-5",
            )}
          >
            {/* Never taller than the window: the width follows the height left for it. */}
            <div className="mx-auto w-full max-w-[calc((100dvh-13rem)*16/9)] min-w-0">
              <ExplainerPlayer key={current.slug} slug={current.slug} title={current.title} />
            </div>
            {several && <UpNext videos={videos} current={current} onPlay={onPlay} />}
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}

/** Light controls on the black strip under the picture, as video players show them. */
const ON_VIDEO = {
  "--media-primary-color": "#fff",
  "--media-secondary-color": "transparent",
  "--media-text-color": "#fff",
  "--media-icon-color": "#fff",
  "--media-control-background": "transparent",
  "--media-control-hover-background": "rgb(255 255 255 / 0.14)",
  "--media-range-track-background": "rgb(255 255 255 / 0.3)",
  "--media-range-bar-color": "var(--primary)",
  "--media-range-thumb-background": "#fff",
  "--media-font-family": "var(--font-sans)",
  "--media-font-size": "0.875rem",
  "--media-button-icon-width": "1.375rem",
  "--media-button-icon-height": "1.375rem",
} as CSSProperties;

/**
 * The video and its controls, from the Kibo UI player (media-chrome). The controls sit in a
 * strip under the picture rather than over it, so they never cover the captions drawn into
 * the bottom of every video. Full screen takes the picture and the strip together.
 */
function ExplainerPlayer({ slug, title }: { slug: string; title: string }) {
  const controllerId = `watch-how-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const frame = useRef<HTMLDivElement>(null);
  const controller = useRef<MediaController>(null);
  useEffect(() => {
    if (controller.current && frame.current) controller.current.fullscreenElement = frame.current;
  }, []);

  return (
    <div
      ref={frame}
      style={ON_VIDEO}
      className="flex flex-col overflow-hidden rounded-lg bg-black [&:fullscreen]:rounded-none"
    >
      <VideoPlayer
        ref={controller}
        id={controllerId}
        className="block aspect-video w-full in-[:fullscreen]:aspect-auto in-[:fullscreen]:min-h-0 in-[:fullscreen]:flex-1"
      >
        {/* The videos' captions are drawn into the picture, so they need no captions track. */}
        <VideoPlayerContent
          slot="media"
          src={videoUrl(slug)}
          aria-label={title}
          autoPlay
          playsInline
          preload="metadata"
          className="size-full object-contain"
        />
      </VideoPlayer>
      {/* `mediacontroller` links a control bar placed outside the player (media-chrome). */}
      <VideoPlayerControlBar {...{ mediacontroller: controllerId }} className="w-full">
        <VideoPlayerPlayButton className="shrink-0" />
        <VideoPlayerSeekBackwardButton seekOffset={10} className="max-sm:hidden" />
        <VideoPlayerSeekForwardButton seekOffset={10} className="max-sm:hidden" />
        <VideoPlayerTimeRange className="min-w-0 flex-1" />
        <VideoPlayerTimeDisplay showDuration className="shrink-0" />
        <VideoPlayerMuteButton className="shrink-0" />
        {/* Phones set loudness with their own buttons. */}
        <VideoPlayerVolumeRange className="max-sm:hidden" />
        <MediaFullscreenButton className="shrink-0 p-2.5" />
      </VideoPlayerControlBar>
    </div>
  );
}

function UpNext({
  videos,
  current,
  onPlay,
}: {
  videos: Explainer[];
  current: Explainer;
  onPlay: (slug: string) => void;
}) {
  return (
    <nav aria-label="Videos for this page" className="flex min-w-0 flex-col gap-2">
      <h3 className="text-muted-foreground px-2 text-xs font-medium">
        Videos For This Page · {videos.length}
      </h3>
      <ul className="flex flex-col gap-1">
        {videos.map((video, index) => {
          const isCurrent = video.slug === current.slug;
          return (
            <li key={video.slug}>
              <button
                type="button"
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => onPlay(video.slug)}
                className={cn(
                  "hover:bg-accent focus-visible:ring-ring flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none focus-visible:ring-2",
                  isCurrent && "bg-accent",
                )}
              >
                {/* A still from the video itself, as video platforms show what is next. */}
                <span className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-black">
                  <video
                    src={`${videoUrl(video.slug)}#t=6`}
                    preload="metadata"
                    muted
                    playsInline
                    tabIndex={-1}
                    aria-hidden="true"
                    className="size-full object-cover"
                  />
                  {isCurrent && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                      <Play className="size-4 fill-current" aria-hidden="true" />
                    </span>
                  )}
                  {!isCurrent && (
                    <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs leading-4 text-white tabular-nums">
                      {lengthOf(video.seconds)}
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{video.title}</span>
                  <span className="text-muted-foreground text-xs">
                    {isCurrent ? "Playing" : `Video ${index + 1} of ${videos.length}`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
