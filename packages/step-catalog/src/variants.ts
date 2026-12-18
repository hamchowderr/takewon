import { z } from "zod";
import { type FileFacts, type MediaFacts, type StepDefinition, StepSetupError } from "./define";
import { DISCLOSURE_CHOICES, KEEP_DISCLOSURE } from "./disclosure";
import { composeParts } from "./editing-parts";
import { wrapLines } from "./editing-parts";
import { duckedMix, MUSIC_UNDER_SPEECH } from "./ducking";
import {
  ALL_ENDING_FIELDS,
  ALL_HOOK_FIELDS,
  BASE_CUTS,
  disclosureBlanks,
  disclosuresIn,
  joinRequest,
  keepDisclosures,
  lengthCutKeeping,
  pairCounts,
  parseLengths,
  parseStarts,
  type Piece,
  startCode,
  takesOf,
  two,
  variantCodes,
  variantCuts,
} from "./variants-cuts";

/**
 * Variant steps: one finished video made into many to test. Other openings (hooks) and
 * endings (calls to action) swapped onto a base cut, shorter cuts for each ad slot, the
 * same video with different opening lines on screen, and teasers from different parts of
 * a song. All plain FFmpeg through /v1/ffmpeg/compose, on the team's own footage. Cuts
 * land in pauses in speech when the toolkit can read them, so no word is cut in half.
 *
 * Each step names its files with short codes ("h02_c01", "15s"), which later steps add
 * to ("9x16", "captioned"), so a finished ad reads "Boots ad h02_c01_15s_9x16".
 */

const { opt, VIDEO_OUT, url, text, number, whole, choice, color, font } = composeParts;
const { evenDown, rateOf, seconds, silent, editStep, textBlock } = composeParts;

type Option = { option: string; argument?: string | number };

const STARTS =
  /^\s*(\d{1,3}(:\d{1,2}){0,2}(\.\d+)?)(\s*,\s*\d{1,3}(:\d{1,2}){0,2}(\.\d+)?){0,5}\s*$/;

const MP3_OUT: Option[] = [
  opt("-vn"),
  opt("-c:a", "libmp3lame"),
  opt("-b:a", "192k"),
  opt("-f", "mp3"),
];

/** Facts of a size known, as an even size and frame rate, or a plain failure. */
function sizeOf(facts: MediaFacts | undefined, what: string): [number, number] {
  if (!facts?.width || !facts.height) {
    throw new StepSetupError(`The ${what}'s size could not be read.`);
  }
  return [evenDown(facts.width), evenDown(facts.height)];
}

const PLACES = { top: 0.24, middle: 0.5 } as const;

/** The file settings Hook And Ending Variants joins, in input order: base, hooks, endings. */
function inputFields(blanks: Record<string, unknown>): string[] {
  const { hooks, endings } = takesOf(blanks);
  return ["video_url", ...hooks, ...endings];
}

/** Hook And Ending Variants' videos, each keeping the disclosure when the step is set to. */
function keepIn(blanks: Record<string, unknown>, facts: FileFacts, outputs: Piece[][]) {
  if (blanks.disclosure !== KEEP_DISCLOSURE) return outputs;
  const said = typeof blanks.disclosure_words === "string" ? blanks.disclosure_words : undefined;
  return keepDisclosures(outputs, disclosuresIn(facts, inputFields(blanks), said));
}

/** The step that lays the team's music under each variant, next to the copy without. */
export const VARIANT_MUSIC_STEP = "recipe-variant-music";
/** The code a variant with music carries, as in "h02_c01_15s_9x16_music". */
export const MUSIC_CODE = "music";

export const variantRecipes: StepDefinition[] = [
  editStep({
    id: "recipe-hook-variants",
    title: "Hook And Ending Variants",
    description:
      "Makes every pairing of openings and endings from one base cut: its own hook, or another hook take in its place, then the same middle, then its own ending, or another call to action. Two other hooks and one other ending give six videos to test, named h01_c01 to h03_c02. Swaps land in a pause, so no word is cut. When the base cut is only the body, each hook take goes in front of it and each ending take after it. A paid creator's disclosure, like \u201cpaid partnership with\u2026\u201d, is found in what they say and kept in every video, even when its hook or ending is swapped out.",
    primaryInput: "video_url",
    readsFirst: ["video_url", ...ALL_HOOK_FIELDS, ...ALL_ENDING_FIELDS],
    readsPauses: ["video_url"],
    // On unless turned off, so a step not yet saved with its defaults keeps it too.
    readsWords: (b) => (b.disclosure === DISCLOSURE_CHOICES[1] ? [] : inputFields(b)),
    askFirst: ["hook_2_url", "hook_3_url", "ending_2_url", "creator"],
    blanks: {
      video_url: url(
        "The base cut, with its own hook at the start and ending at the end, or only the body",
      ).meta({
        title: "Base cut",
      }),
      base_cut: choice(
        BASE_CUTS,
        "Whether the base cut has its own hook and ending, which other takes replace, or is only the body, which every hook take goes in front of",
      ).default(BASE_CUTS[0]),
      hook_1_url: z
        .string()
        .url()
        .optional()
        .describe("The first hook take, used when the base cut is only the body")
        .meta({ title: "Hook take 1" }),
      hook_2_url: z
        .string()
        .url()
        .optional()
        .describe("Another hook take")
        .meta({ title: "Hook take 2" }),
      hook_3_url: z
        .string()
        .url()
        .optional()
        .describe("Another hook take")
        .meta({ title: "Hook take 3" }),
      hook_4_url: z
        .string()
        .url()
        .optional()
        .describe("Another hook take")
        .meta({ title: "Hook take 4" }),
      hook_5_url: z
        .string()
        .url()
        .optional()
        .describe("Another hook take")
        .meta({ title: "Hook take 5" }),
      ending_1_url: z
        .string()
        .url()
        .optional()
        .describe(
          "The first ending take, used when the base cut is only the body. With none, the body's own end closes each video",
        )
        .meta({ title: "Ending take 1" }),
      ending_2_url: z
        .string()
        .url()
        .optional()
        .describe("Another ending, such as a call to action")
        .meta({ title: "Ending take 2" }),
      ending_3_url: z
        .string()
        .url()
        .optional()
        .describe("Another ending, such as a call to action")
        .meta({ title: "Ending take 3" }),
      creator: z
        .string()
        .max(80)
        .optional()
        .describe(
          "Who filmed it. Their files are kept in a folder of their own and named in the ad files list",
        )
        .meta({ title: "Creator" }),
      opening_seconds: number(
        "About how long the base cut's own hook is, in seconds",
        0.5,
        20,
      ).default(3),
      ending_seconds: number(
        "About how long the base cut's own ending is, in seconds",
        0.5,
        30,
      ).default(5),
      ...disclosureBlanks(true),
    },
    outputLabels: (b) => variantCodes(...pairCounts(b)),
    toRequest: (b, facts) => {
      const { bodyOnly, hooks, endings } = takesOf(b);
      const record = b as unknown as Record<string, string>;
      if (bodyOnly) {
        if (hooks.length === 0) {
          throw new StepSetupError(
            "The base cut is only the body, so pick at least one hook take in the step's settings.",
          );
        }
        const base = facts.video_url;
        const size = sizeOf(base, "base cut");
        const urls = [
          b.video_url,
          ...hooks.map((field) => record[field]),
          ...endings.map((field) => record[field]),
        ];
        const factsList = [
          base,
          ...hooks.map((field) => facts[field]),
          ...endings.map((field) => facts[field]),
        ];
        const outputs: Piece[][] = [];
        for (let hook = 1; hook <= hooks.length; hook++) {
          for (let ending = 0; ending < Math.max(1, endings.length); ending++) {
            outputs.push([
              { input: hook },
              { input: 0 },
              ...(endings.length === 0 ? [] : [{ input: hooks.length + 1 + ending }]),
            ]);
          }
        }
        return joinRequest({
          urls,
          facts: factsList,
          size,
          rate: rateOf(base),
          outputs: keepIn(b, facts, outputs),
        });
      }
      if (hooks.length === 0 && endings.length === 0) {
        throw new StepSetupError(
          "Pick at least one other hook or ending take in the step's settings.",
        );
      }
      const base = facts.video_url;
      const duration = base?.duration;
      if (!duration) throw new StepSetupError("The base cut's length could not be read.");
      const size = sizeOf(base, "base cut");
      const { openingEnd, endingStart } = variantCuts({
        duration,
        openingSeconds: b.opening_seconds,
        endingSeconds: b.ending_seconds,
        hasOtherEndings: endings.length > 0,
        pauses: base?.pauses,
      });
      const urls = [
        b.video_url,
        ...hooks.map((field) => record[field]),
        ...endings.map((field) => record[field]),
      ];
      const factsList = [
        base,
        ...hooks.map((field) => facts[field]),
        ...endings.map((field) => facts[field]),
      ];
      const outputs: Piece[][] = [];
      for (let hook = 0; hook <= hooks.length; hook++) {
        for (let ending = 0; ending <= endings.length; ending++) {
          outputs.push([
            hook === 0 ? { input: 0, start: 0, end: openingEnd } : { input: hook },
            { input: 0, start: openingEnd, end: endingStart },
            ...(endings.length === 0
              ? []
              : [
                  ending === 0
                    ? { input: 0, start: endingStart, end: duration }
                    : { input: hooks.length + ending },
                ]),
          ]);
        }
      }
      return joinRequest({
        urls,
        facts: factsList,
        size,
        rate: rateOf(base),
        outputs: keepIn(b, facts, outputs),
      });
    },
  }),
  editStep({
    id: "recipe-length-cuts",
    title: "Length Cuts",
    description:
      "Cuts one video down to each length you list, such as 6, 15, 30 and 60 seconds for ad slots, teasers and Shorts. Each cut keeps the start and can keep your last few seconds too, like a call to action, and ends in a pause rather than mid-word. A video already that short is kept whole. For ads from paid creators, switch on keeping the disclosure, and every cut keeps the line where they say it is an ad.",
    primaryInput: "video_url",
    readsFirst: ["video_url"],
    readsPauses: ["video_url"],
    readsWords: (b) => (b.disclosure === KEEP_DISCLOSURE ? ["video_url"] : []),
    askFirst: ["lengths"],
    blanks: {
      video_url: url("The video"),
      lengths: z
        .string()
        .regex(/^\s*\d{1,3}(\s*,\s*\d{1,3}){0,5}\s*$/)
        .default("15, 30, 60")
        .describe("The lengths to cut, in seconds, separated by commas (up to six)"),
      creator: z
        .string()
        .max(80)
        .optional()
        .describe(
          "Who filmed it. Their files are kept in a folder of their own and named in the ad files list",
        )
        .meta({ title: "Creator" }),
      ending_seconds: number(
        "Seconds of the ending to keep on every cut, such as a call to action. 0 keeps only the start.",
        0,
        30,
      ).default(0),
      ...disclosureBlanks(false),
    },
    outputLabels: (b) => parseLengths(b.lengths).map((length) => `${length}s`),
    toRequest: (b, facts) => {
      const lengths = parseLengths(b.lengths);
      if (lengths.length === 0) {
        throw new StepSetupError("List at least one length between 3 and 600 seconds.");
      }
      const main = facts.video_url;
      const duration = main?.duration;
      if (!duration) throw new StepSetupError("The video's length could not be read.");
      const [disclosure] =
        b.disclosure === KEEP_DISCLOSURE
          ? disclosuresIn(facts, ["video_url"], b.disclosure_words)
          : [null];
      const outputs = lengths.map((target) =>
        lengthCutKeeping({
          duration,
          target,
          keepEnding: b.ending_seconds,
          pauses: main?.pauses,
          disclosure,
        }).map((part) => ({ input: 0, start: part.start, end: part.end })),
      );
      // Without an ending to keep, only the start of the video needs reading, as far as
      // the disclosure when it is said later.
      const reach =
        b.ending_seconds > 0
          ? null
          : Math.min(duration, Math.max(lengths[lengths.length - 1], disclosure?.end ?? 0) + 1);
      return joinRequest({
        urls: [b.video_url],
        facts: [main],
        size: sizeOf(main, "video"),
        rate: rateOf(main),
        outputs,
        fadeOut: true,
        inputOptions: [
          reach !== null && reach < duration ? [opt("-t", seconds(reach))] : undefined,
        ],
      });
    },
  }),
  editStep({
    id: "recipe-opening-lines",
    title: "Opening Lines To Test",
    description:
      "Makes one copy of a video for each opening line you write, with that line shown big over its first seconds, so you can test which hook stops the scroll. Text sits clear of where TikTok, Reels and Shorts put their buttons. Uses your brand font and colour.",
    primaryInput: "video_url",
    brandInputs: { font: "font", box_color: "color" },
    readsFirst: ["video_url"],
    blanks: {
      video_url: url("The video"),
      line_1: text("An opening line, such as a question or a bold claim"),
      line_2: z.string().max(500).optional().describe("Another opening line"),
      line_3: z.string().max(500).optional().describe("Another opening line"),
      line_4: z.string().max(500).optional().describe("Another opening line"),
      line_5: z.string().max(500).optional().describe("Another opening line"),
      seconds: number("How many seconds each line shows for", 1, 10).default(3),
      place: choice(["top", "middle"], "Where the line sits").default("top"),
      font: font.default("Sans"),
      text_color: color.default("white"),
      box_color: color.default("black"),
    },
    outputLabels: (b) =>
      (["line_1", "line_2", "line_3", "line_4", "line_5"] as const)
        .filter((field) => b[field]?.trim())
        .map((_, index) => `t${two(index + 1)}`),
    toRequest: (b, facts) => {
      const lines = [b.line_1, b.line_2, b.line_3, b.line_4, b.line_5].filter(
        (line): line is string => Boolean(line?.trim()),
      );
      const main = facts.video_url;
      const tall = main?.width && main.height ? main.height > main.width : true;
      const show = `:enable='lt(t,${seconds(b.seconds)})'`;
      const extra = `:box=1:boxcolor=${b.box_color}@0.75:boxborderw=24${show}`;
      const filters = [
        `[0:v]setsar=1,format=yuv420p,split=${lines.length}${lines.map((_, index) => `[in${index}]`).join("")}`,
        ...lines.map(
          (line, index) =>
            `[in${index}]${textBlock({
              lines: wrapLines(line, tall ? 18 : 30),
              font: b.font,
              color: b.text_color,
              longest: tall ? 18 : 30,
              top: PLACES[b.place],
              widthShare: 0.8,
              heightShare: tall ? 0.22 : 0.3,
              extra,
            }).join(",")}[out${index}]`,
        ),
      ];
      return {
        inputs: [{ file_url: b.video_url }],
        filters: filters.map((filter) => ({ filter })),
        outputs: lines.map((_, index) => ({
          options: [opt("-map", `[out${index}]`), opt("-map", "0:a?"), ...VIDEO_OUT],
        })),
      };
    },
  }),
  editStep({
    id: "recipe-song-teasers",
    title: "Song Teasers",
    description:
      "Cuts short teasers from different parts of a song or music video, each starting where you say (or spread through it), with a soft fade in and out. Test which part pulls people in: the drop, the chorus or the first verse. A song comes back as MP3s and a music video as videos.",
    primaryInput: "media_url",
    readsFirst: ["media_url"],
    blanks: {
      media_url: url("The song or music video"),
      starts: z
        .string()
        .regex(STARTS)
        .optional()
        .describe(
          "Where each teaser starts, such as 0:45, 1:30 (up to six). Leave empty to spread them through it.",
        ),
      count: whole("How many teasers, when no starts are given", 1, 6).default(3),
      length: number("How long each teaser is, in seconds", 5, 90).default(15),
    },
    outputLabels: (b) => {
      const starts = parseStarts(b.starts);
      return starts.length > 0
        ? starts.map(startCode)
        : Array.from({ length: b.count }, (_, index) => `p${two(index + 1)}`);
    },
    toRequest: (b, facts) => {
      const song = facts.media_url;
      const duration = song?.duration;
      if (!duration) throw new StepSetupError("The song's length could not be read.");
      const given = parseStarts(b.starts);
      const length = Math.min(b.length, duration);
      const starts = (
        given.length > 0
          ? given
          : Array.from(
              { length: b.count },
              (_, index) => (duration * (index + 1)) / (b.count + 1) - length / 2,
            )
      ).map((start) => Math.max(0, Math.min(start, duration - length)));
      const video = song?.hasVideo === true;
      const fadeOut = Math.min(1, length / 4);
      const sound = (start: number, index: number) =>
        `[a${index}]atrim=start=${seconds(start)}:end=${seconds(start + length)},asetpts=PTS-STARTPTS,afade=t=in:d=0.3,afade=t=out:st=${seconds(length - fadeOut)}:d=${seconds(fadeOut)}[s${index}]`;
      const filters = [
        `[0:a]asplit=${starts.length}${starts.map((_, index) => `[a${index}]`).join("")}`,
        ...starts.map(sound),
        ...(video
          ? [
              `[0:v]setsar=1,format=yuv420p,split=${starts.length}${starts.map((_, index) => `[v${index}]`).join("")}`,
              ...starts.map(
                (start, index) =>
                  `[v${index}]trim=start=${seconds(start)}:end=${seconds(start + length)},setpts=PTS-STARTPTS,fade=t=in:d=0.3,fade=t=out:st=${seconds(length - fadeOut)}:d=${seconds(fadeOut)}[o${index}]`,
              ),
            ]
          : []),
      ];
      return {
        inputs: [{ file_url: b.media_url }],
        filters: filters.map((filter) => ({ filter })),
        outputs: starts.map((_, index) => ({
          options: video
            ? [opt("-map", `[o${index}]`), opt("-map", `[s${index}]`), ...VIDEO_OUT]
            : [opt("-map", `[s${index}]`), ...MP3_OUT],
        })),
      };
    },
  }),
  editStep({
    id: VARIANT_MUSIC_STEP,
    title: "Music Under Each Variant",
    description:
      "Lays your team's background music from Settings under each video, looped to its length, dipping while someone talks and faded out at the end, so every ad variant comes as a copy with music next to the one without. Upload the copy without music where the platform wants its own cleared sounds, such as TikTok's Commercial Music Library or Meta's Sound Collection. Until your team adds background music in Settings it is passed over and only the copies without music are made.",
    primaryInput: "video_url",
    brandInputs: { music_url: "music" },
    readsFirst: ["video_url"],
    skipsWithout: "music_url",
    labelsFollow: true,
    blanks: {
      video_url: url("The video"),
      music_url: z
        .string()
        .url()
        .optional()
        .describe("The music track. Left empty, your team's background music from Settings"),
      music_volume: number(
        "Loudness of the music where nobody talks (1 is the track as it is)",
        0,
        2,
      ).default(0.25),
      music_under_speech: z
        .enum(MUSIC_UNDER_SPEECH)
        .describe("Whether the music dips while someone talks")
        .default("dips while someone talks"),
    },
    outputLabels: () => [MUSIC_CODE],
    toRequest: (b, facts) => {
      if (!b.music_url) {
        throw new StepSetupError("Add background music on the Brand page.");
      }
      const main = facts.video_url;
      const duration = main?.duration;
      if (!duration) throw new StepSetupError("The video's length could not be read.");
      const fade = Math.min(1.5, duration / 4);
      // Looped to the video's length, so a short track never stops halfway through an ad.
      const music = `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${silent(main) ? 1 : b.music_volume},atrim=duration=${seconds(duration)},asetpts=PTS-STARTPTS,afade=t=in:d=${seconds(Math.min(0.5, duration / 4))},afade=t=out:st=${seconds(duration - fade)}:d=${seconds(fade)}[music]`;
      const filters = silent(main)
        ? [music]
        : [
            music,
            "[0:a]aresample=48000,aformat=channel_layouts=stereo[voice]",
            // The video's own length, and the voice left as loud as it was.
            ...(b.music_under_speech === "stays at one level"
              ? [
                  "[voice][music]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mixed]",
                ]
              : duckedMix("voice", "music", "mixed")),
          ];
      return {
        inputs: [
          { file_url: b.video_url },
          { file_url: b.music_url, options: [opt("-stream_loop", -1)] },
        ],
        filters: filters.map((filter) => ({ filter })),
        outputs: [
          {
            options: [
              opt("-map", "0:v"),
              opt("-map", silent(main) ? "[music]" : "[mixed]"),
              // The picture is left as it is; only the sound is made again.
              opt("-c:v", "copy"),
              opt("-c:a", "aac"),
              opt("-b:a", "192k"),
              opt("-t", seconds(duration)),
              opt("-movflags", "+faststart"),
              opt("-f", "mp4"),
            ],
          },
        ],
      };
    },
  }),
];
