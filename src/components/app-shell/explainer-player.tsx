"use client";

import type { MediaController } from "media-chrome";
import { MediaFullscreenButton } from "media-chrome/react";
import { type CSSProperties, useEffect, useId, useRef } from "react";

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
import { videoUrl } from "@/lib/watch-how";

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
export function ExplainerPlayer({ slug, title }: { slug: string; title: string }) {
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
