"use client";

import { ChevronDown, CirclePlay, Compass, X } from "lucide-react";

import type { TourId } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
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
 * The one place to learn a page, in the bar along the top: "Watch How" plays the page's
 * video, "Take The Tour" walks through it. A page with both gets one button that opens a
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
        aria-expanded={open}
        aria-controls="watch-how"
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
          {open ? "Close The Video" : "Play The Video"}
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
 * The page's video, at the top of the page. It sits in the page and pushes it down rather
 * than covering it, so the page stays usable while it plays. A page with more than one
 * video lists the others underneath.
 */
export function WatchHowPanel({
  pathname,
  playing,
  onPlay,
  onClose,
}: {
  pathname: string;
  playing: string | null;
  onPlay: (slug: string) => void;
  onClose: () => void;
}) {
  const videos = videosFor(pathname);
  if (videos.length === 0) return null;
  const current = videos.find((video) => video.slug === playing) ?? videos[0];

  return (
    <section
      id="watch-how"
      aria-label="Watch How"
      className="bg-surface flex flex-col gap-3 rounded-xl p-4"
    >
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-medium">{current.title}</h2>
        <span className="text-muted-foreground text-sm">{lengthOf(current.seconds)}</span>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto size-8"
          aria-label="Close the video"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {/* The videos' captions are drawn into the picture, so they need no captions track. */}
      <video
        key={current.slug}
        src={videoUrl(current.slug)}
        controls
        autoPlay
        playsInline
        preload="metadata"
        className="aspect-video w-full max-w-3xl rounded-lg bg-black"
      />
      {videos.length > 1 && <OtherVideos videos={videos} current={current} onPlay={onPlay} />}
    </section>
  );
}

function OtherVideos({
  videos,
  current,
  onPlay,
}: {
  videos: Explainer[];
  current: Explainer;
  onPlay: (slug: string) => void;
}) {
  return (
    <ul aria-label="More videos for this page" className="flex flex-wrap gap-2">
      {videos.map((video) => (
        <li key={video.slug}>
          <Button
            variant={video.slug === current.slug ? "secondary" : "ghost"}
            size="sm"
            aria-current={video.slug === current.slug ? "true" : undefined}
            onClick={() => onPlay(video.slug)}
          >
            {video.title}
            <span className="text-muted-foreground">{lengthOf(video.seconds)}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
