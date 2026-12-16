import { z } from "zod";
import { type StepDefinition, StepSetupError } from "./define";
import {
  choice,
  editStep,
  evenDown,
  FORMATS,
  opt,
  type Option,
  rateOf,
  seconds,
  SHAPE_NAMES,
  SHAPES,
  silent,
  url,
  VIDEO_OUT,
} from "./editing-parts";

/** Editing recipes that fit a video to a length, a voiceover or a format: the second half of `editingRecipes`. */
export const timingRecipes: StepDefinition[] = [
  editStep({
    id: "recipe-fit-to-voiceover",
    title: "Fit a video to a voice-over",
    description:
      "Puts a voice-over on a video and makes the video exactly as long as it: looped, held on its last frame, or sped up or slowed down. The video's own sound is replaced.",
    primaryInput: "audio_url",
    readsFirst: ["audio_url", "video_url"],
    blanks: {
      audio_url: url("The voice-over"),
      video_url: url("The video to fit to it"),
      fit: choice(
        ["loop it", "hold the last frame", "change its speed"],
        "What to do when the video and voice-over are not the same length",
      ).default("loop it"),
    },
    toRequest: (b, facts) => {
      const voice = facts.audio_url?.duration;
      const video = facts.video_url?.duration;
      if (!voice) {
        throw new StepSetupError("The voice-over's length could not be read.");
      }
      if (b.fit !== "loop it" && !video) {
        throw new StepSetupError("The video's length could not be read.");
      }
      const picture =
        b.fit === "hold the last frame"
          ? `tpad=stop_mode=clone:stop_duration=${seconds(Math.max(0, voice - video!) + 1)},`
          : b.fit === "change its speed"
            ? `setpts=${(voice / video!).toFixed(6)}*PTS,`
            : "";
      return {
        inputs: [
          {
            file_url: b.video_url,
            ...(b.fit === "loop it" ? { options: [opt("-stream_loop", -1)] } : {}),
          },
          { file_url: b.audio_url },
        ],
        filters: [{ filter: `[0:v]${picture}setsar=1,format=yuv420p[v]` }],
        outputs: [
          {
            options: [
              opt("-map", "[v]"),
              opt("-map", "1:a"),
              opt("-t", seconds(voice)),
              ...VIDEO_OUT,
            ],
          },
        ],
      };
    },
  }),
  editStep({
    id: "recipe-slideshow",
    title: "Pictures over a voice-over",
    description:
      "Shows pictures one after another over a voice-over or a song, each for an equal share of its length, with a slow zoom on each. With nothing picked it plays over your first music track. Put Captions after it for a captioned video.",
    primaryInput: null,
    listInput: { field: "image_urls", itemKey: "image_url" },
    brandInputs: { audio_url: "music" },
    readsFirst: ["audio_url"],
    blanks: {
      image_urls: z
        .array(z.object({ image_url: z.string().url().describe("URL of one picture") }))
        .min(1)
        .max(30)
        .describe("The pictures, in the order they show"),
      audio_url: url("The voice-over or song"),
      shape: choice(SHAPE_NAMES, "The shape of the video").default("vertical"),
      zoom: z.boolean().default(true).describe("Zoom in slowly on each picture"),
    },
    toRequest: (b, facts) => {
      const length = facts.audio_url?.duration;
      if (!length) throw new StepSetupError("The sound's length could not be read.");
      const [w, h] = SHAPES[b.shape];
      const rate = 30;
      const count = b.image_urls.length;
      const frames = Math.max(1, Math.round((length / count) * rate));
      const scenes = b.image_urls.map(
        (_, index) =>
          // Twice the size first, so the zoom moves smoothly instead of in steps.
          `[${index}:v]scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${
            h * 2
          },setsar=1,zoompan=z='${b.zoom ? `1+0.12*on/${frames}` : "1"}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${rate}[s${index}]`,
      );
      const joined = `${b.image_urls.map((_, index) => `[s${index}]`).join("")}concat=n=${count}:v=1:a=0,format=yuv420p[v]`;
      return {
        inputs: [
          ...b.image_urls.map((item) => ({ file_url: item.image_url })),
          { file_url: b.audio_url },
        ],
        filters: [...scenes, joined].map((filter) => ({ filter })),
        outputs: [
          {
            options: [
              opt("-map", "[v]"),
              opt("-map", `${count}:a`),
              opt("-t", seconds(length)),
              ...VIDEO_OUT,
            ],
          },
        ],
      };
    },
  }),
  editStep({
    id: "recipe-intro-outro",
    title: "Add your intro and outro",
    description:
      "Plays your intro before the video and your outro after it, both set once in Settings. Each is fitted to the video's size, with black bars if its shape differs.",
    primaryInput: "video_url",
    brandInputs: { intro_url: "intro", outro_url: "outro" },
    readsFirst: ["video_url", "intro_url", "outro_url"],
    blanks: {
      video_url: url("The video"),
      intro_url: z.string().url().optional().describe("The intro video"),
      outro_url: z.string().url().optional().describe("The outro video"),
    },
    toRequest: (b, facts) => {
      const parts = [
        ...(b.intro_url ? [{ url: b.intro_url, facts: facts.intro_url }] : []),
        { url: b.video_url, facts: facts.video_url },
        ...(b.outro_url ? [{ url: b.outro_url, facts: facts.outro_url }] : []),
      ];
      if (parts.length === 1) {
        throw new StepSetupError("Add an intro or an outro on the Brand page.");
      }
      const main = facts.video_url;
      if (!main?.width || !main.height) {
        throw new StepSetupError("The video's size could not be read.");
      }
      const w = evenDown(main.width);
      const h = evenDown(main.height);
      const rate = rateOf(main);
      const sound = parts.some((part) => !silent(part.facts));
      const filters = parts.map(
        (_, index) =>
          `[${index}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${rate},format=yuv420p[v${index}]`,
      );
      if (sound) {
        parts.forEach((part, index) => {
          if (!silent(part.facts)) {
            filters.push(`[${index}:a]aresample=48000,aformat=channel_layouts=stereo[a${index}]`);
          } else if (part.facts?.duration) {
            filters.push(
              `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds(part.facts.duration)}[a${index}]`,
            );
          } else {
            throw new StepSetupError(
              "One of the videos has no sound and its length could not be read.",
            );
          }
        });
      }
      const pieces = parts.map((_, index) => `[v${index}]${sound ? `[a${index}]` : ""}`).join("");
      filters.push(
        `${pieces}concat=n=${parts.length}:v=1:a=${sound ? 1 : 0}${sound ? "[v][a]" : "[v]"}`,
      );
      return {
        inputs: parts.map((part) => ({ file_url: part.url })),
        filters: filters.map((filter) => ({ filter })),
        outputs: [
          {
            options: [opt("-map", "[v]"), ...(sound ? [opt("-map", "[a]")] : []), ...VIDEO_OUT],
          },
        ],
      };
    },
  }),
  editStep({
    id: "recipe-change-format",
    title: "Change the file type",
    description:
      "Saves a file as another type, such as MOV to MP4 or video to MP3. When the new type can hold the picture and sound as they are, they are copied, which takes seconds instead of minutes.",
    primaryInput: "media_url",
    blanks: {
      media_url: url("The video or audio file"),
      to: choice(
        Object.keys(FORMATS) as ["MP4", "MOV", "WebM", "MP3", "WAV"],
        "The new type",
      ).default("MP4"),
      quick: z
        .boolean()
        .default(true)
        .describe("Copy the picture and sound as they are when the new type can hold them"),
    },
    toRequest: (b) => {
      const target = FORMATS[b.to];
      const options: Option[] =
        b.to === "MP3"
          ? [opt("-vn"), opt("-c:a", "libmp3lame"), opt("-b:a", "192k")]
          : b.to === "WAV"
            ? [opt("-vn"), opt("-c:a", "pcm_s16le")]
            : b.to === "WebM"
              ? [
                  opt("-c:v", "libvpx-vp9"),
                  opt("-crf", 32),
                  opt("-b:v", 0),
                  opt("-deadline", "good"),
                  opt("-cpu-used", 4),
                  opt("-row-mt", 1),
                  opt("-c:a", "libopus"),
                ]
              : b.quick
                ? [opt("-c", "copy")]
                : [
                    opt("-c:v", "libx264"),
                    opt("-preset", "veryfast"),
                    opt("-crf", 21),
                    opt("-c:a", "aac"),
                  ];
      return {
        inputs: [{ file_url: b.media_url }],
        filters: [],
        outputs: [
          {
            options: [
              ...(target.video ? [opt("-map", "0:v:0?"), opt("-map", "0:a:0?")] : []),
              ...options,
              ...(b.to === "MP4" ? [opt("-movflags", "+faststart")] : []),
              opt("-f", target.format),
            ],
          },
        ],
      };
    },
  }),
];
