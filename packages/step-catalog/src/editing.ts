import { z } from "zod";
import { type StepDefinition, StepSetupError } from "./define";
import { drawtextValue } from "./recipes-parts";
import {
  choice,
  color,
  CORNERS,
  editStep,
  evenDown,
  fill,
  font,
  number,
  opt,
  PICTURE_OUT,
  PIP_SIZES,
  rateOf,
  seconds,
  silent,
  SPEAKER_SIZES,
  splitScreen,
  text,
  textBlock,
  titleFromFileName,
  twoVideoBlanks,
  twoVideoSound,
  url,
  VIDEO_OUT,
  whole,
  wrapLines,
} from "./editing-parts";
import { timingRecipes } from "./editing-timing";

/**
 * Editing steps: layouts that put two videos in one frame, a green screen, cards and
 * titles made from the team's brand, and the small jobs that sit around them. Each is one
 * FFmpeg request to /v1/ffmpeg/compose. Several read their files' length, size and sound
 * first (`readsFirst`), so the request fits them exactly instead of guessing.
 */

export const editingRecipes: StepDefinition[] = [
  editStep({
    id: "recipe-picture-in-picture",
    title: "Picture in picture",
    description:
      "Plays a second video in a box in one corner of the main one, like a reaction or a face cam. The box has a border in your brand colour. Pick whose sound to keep and which video decides the length.",
    primaryInput: "video_url",
    brandInputs: { border_color: "color" },
    readsFirst: ["video_url", "other_video_url"],
    blanks: {
      ...twoVideoBlanks,
      other_video_url: url("The video in the box"),
      corner: choice(CORNERS, "Which corner the box sits in").default("bottom right"),
      size: choice(
        Object.keys(PIP_SIZES) as ["small", "medium", "large"],
        "How big the box is",
      ).default("medium"),
      border: whole("Border thickness in pixels; 0 for none", 0, 60).default(8),
      border_color: color.default("white"),
    },
    toRequest: (b, facts) => {
      const endsWithOther = b.ends === "with the other video";
      const share = PIP_SIZES[b.size];
      const margin = "trunc(W*0.04)";
      const x = b.corner.endsWith("right") ? `W-w-${margin}` : margin;
      const y = b.corner.startsWith("bottom") ? `H-h-${margin}` : margin;
      const filters = [
        `[0:v]${endsWithOther ? "tpad=stop_mode=clone:stop_duration=86400" : "null"}[main]`,
        // The box is a share of the main video's width and keeps its own shape.
        `[1:v][main]scale2ref=w='trunc(main_w*${share}/2)*2':h='trunc(ow*ih/iw/2)*2'[inset][base]`,
        b.border > 0
          ? `[inset]pad=w=iw+${2 * b.border}:h=ih+${2 * b.border}:x=${b.border}:y=${b.border}:color=${b.border_color}[box]`
          : "[inset]null[box]",
        `[base][box]overlay=x='${x}':y='${y}':${endsWithOther ? "shortest=1" : "eof_action=pass"},setsar=1,format=yuv420p[v]`,
      ];
      const sound = twoVideoSound(b.sound, facts, endsWithOther);
      return {
        inputs: [{ file_url: b.video_url }, { file_url: b.other_video_url }],
        filters: [...filters, ...sound.filters].map((filter) => ({ filter })),
        outputs: [
          {
            options: [
              opt("-map", "[v]"),
              ...sound.map,
              ...(sound.length ? [opt("-t", seconds(sound.length))] : []),
              ...VIDEO_OUT,
            ],
          },
        ],
      };
    },
  }),
  editStep({
    id: "recipe-stack",
    title: "Stack two videos",
    description:
      "Makes a vertical video with the main video on top and another underneath, each filling its half, with a line in your brand colour between them. For reactions, gameplay under a talking head, or before and after.",
    primaryInput: "video_url",
    brandInputs: { divider_color: "color" },
    readsFirst: ["video_url", "other_video_url"],
    blanks: {
      ...twoVideoBlanks,
      other_video_url: url("The video underneath"),
      top_share: whole("How much of the height the top video takes, in percent", 20, 80).default(
        50,
      ),
      divider: whole("Thickness of the line between them in pixels; 0 for none", 0, 60).default(6),
      divider_color: color.default("white"),
    },
    toRequest: (b, facts) => {
      const height = 1920 - b.divider;
      const top = evenDown((height * b.top_share) / 100);
      return splitScreen(b, facts, {
        stack: "vstack",
        first: [1080, top],
        second: [1080, evenDown(height - top)],
      });
    },
  }),
  editStep({
    id: "recipe-side-by-side",
    title: "Side by side",
    description:
      "Makes a wide video with the main video on the left and another on the right, each filling its side, with a line in your brand colour between them.",
    primaryInput: "video_url",
    brandInputs: { divider_color: "color" },
    readsFirst: ["video_url", "other_video_url"],
    blanks: {
      ...twoVideoBlanks,
      other_video_url: url("The video on the right"),
      left_share: whole("How much of the width the left video takes, in percent", 20, 80).default(
        50,
      ),
      divider: whole("Thickness of the line between them in pixels; 0 for none", 0, 60).default(6),
      divider_color: color.default("white"),
    },
    toRequest: (b, facts) => {
      const width = 1920 - b.divider;
      const left = evenDown((width * b.left_share) / 100);
      return splitScreen(b, facts, {
        stack: "hstack",
        first: [left, 1080],
        second: [evenDown(width - left), 1080],
      });
    },
  }),
  editStep({
    id: "recipe-green-screen",
    title: "Green screen over a background",
    description:
      "Takes out the green behind someone filmed in front of a green screen and puts them over a picture, such as a screenshot, a slide or a product page. A tall picture can scroll slowly down behind them.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The video filmed in front of the green screen"),
      background_url: url("The picture to put behind them"),
      key_color: color.default("#00FF00").describe("The screen's colour, usually #00FF00"),
      similarity: number(
        "How close a colour must be to the screen's to be taken out, from 0.01 to 1. Raise it if green is left behind; lower it if the person starts to vanish.",
        0.01,
        1,
      ).default(0.25),
      softness: number("How soft the edges are, from 0 to 1", 0, 1).default(0.08),
      speaker_size: choice(
        Object.keys(SPEAKER_SIZES) as ["full frame", "large", "medium", "small"],
        "How much of the height the person takes",
      ).default("full frame"),
      speaker_place: choice(["middle", "left", "right"], "Where the person stands").default(
        "middle",
      ),
      scroll: z
        .boolean()
        .default(false)
        .describe("Scroll slowly down a picture that is taller than the video"),
      scroll_speed: whole("How fast it scrolls, in pixels each second", 1, 2000).default(40),
    },
    toRequest: (b) => {
      const share = SPEAKER_SIZES[b.speaker_size];
      const x =
        b.speaker_place === "left"
          ? "trunc(W*0.04)"
          : b.speaker_place === "right"
            ? "W-w-trunc(W*0.04)"
            : "(W-w)/2";
      // The picture covers the whole frame, keeping its shape; whatever is left over is
      // cut at the sides, or scrolled through from the top.
      const cover = `w='if(gt(iw/ih,main_w/main_h),trunc(main_h*iw/ih/2)*2,main_w)':h='if(gt(iw/ih,main_w/main_h),main_h,trunc(main_w*ih/iw/2)*2)'`;
      const backY = b.scroll ? `-min(h-H,t*${b.scroll_speed})` : "(H-h)/2";
      const filters = [
        "[0:v]split[front][size]",
        "[size]drawbox=c=black:t=fill[canvas]",
        `[1:v][front]scale2ref=${cover}[back][person]`,
        `[canvas][back]overlay=x='(W-w)/2':y='${backY}':shortest=1[behind]`,
        `[person]chromakey=color=${b.key_color}:similarity=${b.similarity}:blend=${b.softness}${
          share < 1 ? `,scale=-2:'trunc(ih*${share}/2)*2'` : ""
        }[keyed]`,
        `[behind][keyed]overlay=x='${x}':y='H-h':shortest=1,setsar=1,format=yuv420p[v]`,
      ];
      return {
        inputs: [
          { file_url: b.video_url },
          // A picture repeats for as long as the video plays.
          { file_url: b.background_url, options: [opt("-loop", 1)] },
        ],
        filters: filters.map((filter) => ({ filter })),
        outputs: [{ options: [opt("-map", "[v]"), opt("-map", "0:a?"), ...VIDEO_OUT] }],
      };
    },
  }),
  editStep({
    id: "recipe-quote-card",
    title: "Quote card",
    description:
      'Writes a quote, or any short line, on your card template from Settings, in your font, wrapped to fit. Makes a picture the size of the template. Good for quote posts, "Part 2" cards and covers.',
    primaryInput: null,
    brandInputs: { template_url: "card", font: "font" },
    blanks: {
      template_url: url("The card picture to write on"),
      text: text("The quote or line to write"),
      attribution: z
        .string()
        .max(120)
        .optional()
        .describe("Who said it, written smaller underneath"),
      font: font.default("The Bold Font"),
      text_color: color.default("white"),
      longest_line: whole("Most letters on one line before it wraps", 8, 60).default(22),
    },
    toRequest: (b) => {
      const lines = wrapLines(b.text, b.longest_line);
      const block = textBlock({
        lines,
        font: b.font,
        color: b.text_color,
        longest: b.longest_line,
        top: b.attribution ? 0.46 : 0.5,
        heightShare: 0.55,
      });
      const below = b.attribution?.trim()
        ? [
            `drawtext=font='${b.font}':text=${drawtextValue(`— ${b.attribution.trim()}`)}:fontsize='h*0.032':fontcolor=${b.text_color}@0.85:x='(w-text_w)/2':y='h*0.8'`,
          ]
        : [];
      return {
        inputs: [{ file_url: b.template_url }],
        filters: [{ filter: `[0:v]${[...block, ...below].join(",")}[outv]` }],
        outputs: [{ options: [opt("-map", "[outv]"), ...PICTURE_OUT] }],
      };
    },
  }),
  editStep({
    id: "recipe-video-card",
    title: "Add a card to a video",
    description:
      'Adds a few seconds of your card template from Settings, with a line of text on it, at the end or the start of a video. For "Follow for more", "Part 2 tomorrow" or a title card. The card takes the video\'s size. Until your team adds a card template in Settings it is passed over and the video goes on without a card.',
    primaryInput: "video_url",
    brandInputs: { template_url: "card", font: "font" },
    readsFirst: ["video_url"],
    skipsWithout: "template_url",
    blanks: {
      video_url: url("The video"),
      template_url: z
        .string()
        .url()
        .optional()
        .describe("The card picture. Left empty, your team's card template from Settings"),
      text: text("The line to write on the card").default("Follow for more"),
      place: choice(["at the end", "at the start"], "Where the card goes").default("at the end"),
      card_seconds: number("How long the card shows, in seconds", 1, 15).default(3),
      font: font.default("The Bold Font"),
      text_color: color.default("white"),
    },
    toRequest: (b, facts) => {
      const video = facts.video_url;
      if (!video?.width || !video.height) {
        throw new StepSetupError(
          "The video's size could not be read, so the card cannot be made to match it.",
        );
      }
      const w = evenDown(video.width);
      const h = evenDown(video.height);
      const rate = rateOf(video);
      const sound = !silent(video);
      const lines = wrapLines(b.text, 24);
      const card = `[1:v]${fill(w, h)},fps=${rate},trim=duration=${b.card_seconds},format=yuv420p,${textBlock(
        { lines, font: b.font, color: b.text_color, longest: 24 },
      ).join(",")}[card]`;
      const main = `[0:v]scale=${w}:${h},setsar=1,fps=${rate},format=yuv420p[main]`;
      const filters = [card, main];
      if (sound) {
        filters.push(
          `anullsrc=r=48000:cl=stereo,atrim=duration=${b.card_seconds}[quiet]`,
          "[0:a]aresample=48000,aformat=channel_layouts=stereo[mainsound]",
        );
      }
      const pieces =
        b.place === "at the end"
          ? sound
            ? "[main][mainsound][card][quiet]"
            : "[main][card]"
          : sound
            ? "[card][quiet][main][mainsound]"
            : "[card][main]";
      filters.push(`${pieces}concat=n=2:v=1:a=${sound ? 1 : 0}${sound ? "[v][a]" : "[v]"}`);
      return {
        inputs: [
          { file_url: b.video_url },
          { file_url: b.template_url, options: [opt("-loop", 1)] },
        ],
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
    id: "recipe-title-on-picture",
    title: "Title on a picture",
    description:
      "Writes a title across a band in your brand colour on a picture, such as a frame for a thumbnail, with your logo in the corner. Leave the title empty to use the name of the file that started the run.",
    primaryInput: "image_url",
    brandInputs: { band_color: "color", font: "font", logo_url: "logo" },
    startInputs: { file_name: "file_name" },
    blanks: {
      image_url: url("The picture"),
      title: z
        .string()
        .max(200)
        .optional()
        .describe("The title. Empty uses the name of the file that started the run"),
      file_name: z
        .string()
        .max(500)
        .optional()
        .describe("The name of the file that started the run"),
      place: choice(["bottom", "top", "middle"], "Where the title goes").default("bottom"),
      band_color: color.default("black"),
      text_color: color.default("white"),
      font: font.default("The Bold Font"),
      logo_url: z.string().url().optional().describe("The logo for the corner"),
    },
    toRequest: (b) => {
      const words = b.title?.trim() || titleFromFileName(b.file_name ?? "");
      if (!words) {
        throw new StepSetupError(
          "This step has no title to write. Type one, or start the automation with a file whose name is the title.",
        );
      }
      const lines = wrapLines(words, 28).slice(0, 3);
      const middle = b.place === "top" ? 0.16 : b.place === "middle" ? 0.5 : 0.84;
      const bandHeight = `ih*${(0.1 + lines.length * 0.07).toFixed(2)}`;
      const bandY = `ih*${middle}-${bandHeight}/2`;
      const picture = [
        `drawbox=x=0:y='${bandY}':w=iw:h='${bandHeight}':color=${b.band_color}@0.85:t=fill`,
        ...textBlock({
          lines,
          font: b.font,
          color: b.text_color,
          longest: 28,
          top: middle,
          widthShare: 0.9,
          heightShare: 0.07 * lines.length,
        }),
      ].join(",");
      const logo = b.logo_url;
      const logoY = b.place === "top" ? "H-h-trunc(H*0.04)" : "trunc(H*0.04)";
      const filters = logo
        ? [
            `[0:v]${picture}[titled]`,
            "[1:v][titled]scale2ref=w='trunc(main_w*0.14/2)*2':h='trunc(ow*ih/iw/2)*2'[logo][base]",
            `[base][logo]overlay=shortest=1:x='W-w-trunc(W*0.04)':y='${logoY}'[outv]`,
          ]
        : [`[0:v]${picture}[outv]`];
      // FFmpeg 7 drops the frame when scale2ref pairs two single pictures, so
      // both are looped and the overlay stops with them (one frame is kept).
      const still = [opt("-loop", 1)];
      return {
        inputs: logo
          ? [
              { file_url: b.image_url, options: still },
              { file_url: logo, options: still },
            ]
          : [{ file_url: b.image_url }],
        filters: filters.map((filter) => ({ filter })),
        outputs: [{ options: [opt("-map", "[outv]"), ...PICTURE_OUT] }],
      };
    },
  }),
  editStep({
    id: "recipe-frame-choices",
    title: "Frames to choose from",
    description:
      "Saves several frames spread evenly through a video as pictures, so there is a choice of thumbnails. Put Title on a picture after it to make each one a thumbnail.",
    primaryInput: "video_url",
    readsFirst: ["video_url"],
    blanks: {
      video_url: url("The video"),
      count: whole("How many frames", 2, 8).default(4),
    },
    toRequest: (b, facts) => {
      const length = facts.video_url?.duration;
      if (!length) {
        throw new StepSetupError(
          "The video's length could not be read, so the frames cannot be spread through it.",
        );
      }
      return {
        inputs: [{ file_url: b.video_url }],
        filters: [],
        // One picture per output, each from a later point in the video.
        outputs: Array.from({ length: b.count }, (_, index) => ({
          options: [
            opt("-map", "0:v:0"),
            opt("-ss", seconds((length * (index + 1)) / (b.count + 1))),
            ...PICTURE_OUT,
          ],
        })),
      };
    },
  }),
  ...timingRecipes,
];
