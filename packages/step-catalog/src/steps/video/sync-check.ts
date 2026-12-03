import { z } from "zod";
import { defineStep } from "../../define";

/**
 * Only in the toolkit fork (docs/video/sync_check.md there). Not listed as a step:
 * Clean Up Pauses And Retakes sends it for each file it made, to check that every join
 * kept the voice on the lips (convex/lib/cleanup.ts).
 */
export const videoSyncCheck = defineStep({
  id: "video-sync-check",
  category: "video",
  title: "Check lip sync",
  description:
    "Checks an edited video against the recording it was cut from and says, join by join, whether the voice stayed on the lips. No AI.",
  endpoint: "/v1/video/sync/check",
  method: "POST",
  output: "json",
  results: {
    in_sync: "Whether every checked join is in sync, or null when none could be checked",
    checked: "How many joins were checked",
    off: "How many joins are out of sync",
    worst_ms: "The largest gap between voice and picture, in milliseconds",
    joins: "Each join, with where it is in seconds and how late the voice is in milliseconds",
  },
  primaryInput: "video_url",
  input: z.object({
    video_url: z.string().url().describe("The edited video"),
    source_url: z.string().url().describe("The recording it was cut from"),
    segments: z
      .array(
        z.object({
          start: z.number().min(0),
          end: z.number().min(0),
          output: z.number().min(0).optional(),
        }),
      )
      .min(1)
      .max(2000)
      .describe("The stretches of the recording kept, in order, in the recording's seconds"),
    rate: z.number().min(10).max(60).optional().describe("The edit's frame rate"),
    lead_frames: z
      .number()
      .int()
      .min(0)
      .max(30)
      .optional()
      .describe("Frames each join's sound starts before its picture (a J-cut)"),
    webhook_url: z.string().url().optional(),
    id: z.string().optional(),
  }),
});
