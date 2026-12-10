import { z } from "zod";
import { defineStep } from "../../define";

export const ffmpegOption = z.object({
  option: z.string().describe("A setting such as -c:v"),
  argument: z.union([z.string(), z.number(), z.null()]).optional().describe("Its value"),
});

export const ffmpegCompose = defineStep({
  id: "ffmpeg-compose",
  category: "ffmpeg",
  title: "Custom edit",
  description:
    "A custom edit for what no other step does: change a file's format, join files, filter them or lay one over another, all in one request. A video it makes plays right in the browser.",
  endpoint: "/v1/ffmpeg/compose",
  method: "POST",
  output: "files",
  primaryInput: null,
  input: z.object({
    inputs: z
      .array(
        z.object({
          file_url: z.string().url().describe("URL of one input file"),
          options: z.array(ffmpegOption).optional().describe("Flags for this input, such as -ss"),
        }),
      )
      .min(1)
      .describe("Input files, each with its own settings if needed"),
    filters: z
      .array(z.object({ filter: z.string().describe("One FFmpeg filter, such as scale=1280:-2") }))
      .optional()
      .describe("Filters to apply"),
    outputs: z
      .array(
        z.object({
          options: z.array(ffmpegOption).describe("Flags for this output, such as -c:v"),
        }),
      )
      .min(1)
      .describe("One entry per output file, each with its settings"),
    global_options: z.array(ffmpegOption).optional().describe("Flags for the whole command"),
    metadata: z
      .object({
        thumbnail: z.boolean().optional().describe("Also return a thumbnail of each output"),
        filesize: z.boolean().optional().describe("Also return each output's size"),
        duration: z.boolean().optional().describe("Also return each output's length"),
        bitrate: z.boolean().optional().describe("Also return each output's bitrate"),
        encoder: z.boolean().optional().describe("Also return the encoder that made each output"),
      })
      .optional()
      .describe("Extra details to report about each output"),
    webhook_url: z.string().url().optional(),
    id: z.string().optional(),
  }),
});
