import { z } from "zod";
import { defineStep } from "../../define";

export const mediaDownload = defineStep({
  id: "media-download",
  category: "media",
  title: "Download media",
  description:
    "Downloads media from any yt-dlp supported URL (YouTube, Vimeo, social platforms, etc). Supports format selection, audio extraction, thumbnail and subtitle download.",
  endpoint: "/v1/BETA/media/download",
  method: "POST",
  output: "json",
  results: {
    "media.media_url": "Address of the downloaded file",
    "media.title": "The video's title on the site",
    "media.description": "The video's description on the site",
    "media.uploader": "Who posted it",
    "media.upload_date": "When it was posted, YYYYMMDD",
    "media.duration": "Length in seconds",
    "media.view_count": "Views on the site",
    thumbnails: "Thumbnails, each with its image_url, when asked for",
    subtitles: "Subtitles by language code, when asked for",
  },
  primaryInput: "media_url",
  input: z.object({
    media_url: z.string().url().describe("URL of the media to download"),
    cloud_upload: z.boolean().optional().describe("Upload downloaded media to cloud storage"),
    filename: z
      .string()
      .optional()
      .describe(
        "Where in the bucket to put it (a key such as folder/name.mp4); its own name by default",
      ),
    cookie: z.string().optional().describe("Cookie string, path, or URL for authentication"),
    format: z
      .object({
        quality: z.string().optional().describe("Which quality to pick, such as best"),
        format_id: z
          .string()
          .optional()
          .describe("A site's own id for one format, to pick exactly that file"),
        resolution: z.string().optional().describe("Picture size to pick, such as 720p"),
        video_codec: z.string().optional().describe("Video codec to prefer, such as h264"),
        audio_codec: z.string().optional().describe("Audio codec to prefer, such as aac"),
      })
      .optional()
      .describe("Format selection options"),
    audio: z
      .object({
        extract: z.boolean().optional().describe("Keep only the sound, as an audio file"),
        format: z.string().optional().describe("Audio format, such as mp3 or m4a"),
        quality: z.string().optional().describe("Audio quality, such as 192"),
      })
      .optional()
      .describe("Audio extraction options"),
    thumbnails: z
      .object({
        download: z.boolean().optional().describe("Also download the thumbnail"),
        download_all: z
          .boolean()
          .optional()
          .describe("Download every thumbnail the site has, not just the main one"),
        formats: z
          .array(z.string())
          .optional()
          .describe("With convert, the picture format to convert to (the first one), such as jpg"),
        convert: z.boolean().optional().describe("Convert thumbnails to the format in formats"),
        embed_in_audio: z
          .boolean()
          .optional()
          .describe("Put the thumbnail inside the audio file as its cover"),
      })
      .optional()
      .describe("Thumbnail download options"),
    subtitles: z
      .object({
        download: z.boolean().optional().describe("Also download subtitles"),
        languages: z
          .array(z.string())
          .optional()
          .describe("Language codes of the subtitles to get, such as en"),
        format: z.enum(["srt", "vtt", "json3"]).optional().describe("Subtitle file format"),
        cloud_upload: z
          .boolean()
          .optional()
          .describe("Upload the subtitles to cloud storage (on by default)"),
      })
      .optional()
      .describe("Subtitle download options"),
    download: z
      .object({
        max_filesize: z.number().int().optional().describe("Largest file to download, in bytes"),
        rate_limit: z.string().optional().describe("Top download speed, such as 50K"),
        retries: z
          .number()
          .int()
          .optional()
          .describe("How many times to try again after a failed download"),
      })
      .optional()
      .describe("Download behavior options"),
    webhook_url: z.string().url().optional().describe("Callback URL for async job completion"),
    id: z.string().optional().describe("Custom identifier echoed back in the response"),
  }),
});
