import { z } from "zod";
import { defineStep } from "../../define";

export const mediaMetadata = defineStep({
  id: "media-metadata",
  category: "media",
  title: "Media metadata",
  description:
    "Extracts full FFprobe metadata from a media file: format, codecs, resolution, duration, bitrates, streams.",
  endpoint: "/v1/media/metadata",
  method: "POST",
  output: "json",
  results: {
    duration: "Length in seconds",
    filesize: "Size in bytes",
    format: "Container format",
    width: "Picture width in pixels",
    height: "Picture height in pixels",
    resolution: "Picture size as width x height",
    fps: "Frames per second",
    video_codec: "Video codec",
    audio_codec: "Audio codec",
    audio_channels: "Number of sound channels",
    has_video: "Whether it has a picture",
    has_audio: "Whether it has sound",
  },
  primaryInput: "media_url",
  input: z.object({
    media_url: z.string().url().describe("URL of the media file to analyze"),
    webhook_url: z.string().url().optional().describe("Callback URL for async job completion"),
    id: z.string().optional().describe("Custom identifier echoed back in the response"),
  }),
});
