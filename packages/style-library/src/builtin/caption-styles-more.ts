import type { CaptionLook, CaptionLookKind, CaptionPosition } from "@takewon/automation-core";

import type { StyleEntry } from "../types";
import { captionStyleId } from "./caption-kits";

/**
 * More caption styles, for the library and caption kits. Each one is our own setting of
 * the caption step, drawn by the toolkit's captions: they started from the caption styles
 * of subtle (https://github.com/0xpratzyy/subtle, MIT licence, Copyright (c) 2026 Refs;
 * the notice is in LICENSE-subtle beside this package). Only their ideas and colours were
 * taken, under new names: subtle renders with Remotion, which Takewon never uses, so a
 * move our captions cannot draw (a word behind the speaker, letters that bounce on an arc)
 * became the nearest look they can draw.
 *
 * Fonts are ones the toolkit ships; a style that names none gets the brand font.
 */

type Row = {
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  look: CaptionLook;
};

const BOTTOM: CaptionPosition = "bottom_center";
const MIDDLE: CaptionPosition = "middle_center";
const TOP: CaptionPosition = "top_center";

/** A look with the plain parts filled in: no outline unless asked, white text, at the bottom. */
function look(kind: CaptionLookKind, set: CaptionLook): CaptionLook {
  const filled: CaptionLook = {
    style: kind,
    line_color: "#FFFFFF",
    outline_width: 0,
    position: BOTTOM,
    ...set,
  };
  // One word at a time is drawn in the word colour, so it matches the line colour here.
  if (kind === "word_by_word" && !set.word_color) filled.word_color = filled.line_color;
  return filled;
}

const ROWS: Row[] = [
  {
    name: "Soft Lime",
    summary: "Lowercase pale lime lines with a soft shadow.",
    whenToUse: "Calm talking-head videos and wellness or lifestyle brands.",
    tags: ["soft", "lowercase", "calm"],
    look: look("classic", {
      font_size: 80,
      max_words_per_line: 3,
      line_color: "#D8F9AB",
      shadow_offset: 2,
    }),
  },
  {
    name: "Billboard",
    summary: "One huge serif word at a time in deep rose, popping in.",
    whenToUse: "Hooks and statements on clean, bright backgrounds.",
    tags: ["one word", "serif", "huge", "pop"],
    look: look("word_by_word", {
      font_family: "Playfair Display",
      font_size: 200,
      bold: true,
      line_color: "#952850",
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Stacked Blocks",
    summary: "Capitals on a warm orange block at the top, each line popping in.",
    whenToUse: "Titles of a point and list-style clips.",
    tags: ["box", "capitals", "top", "pop"],
    look: look("classic", {
      font_size: 64,
      bold: true,
      all_caps: true,
      max_words_per_line: 6,
      line_color: "#FDFCF9",
      box: true,
      box_color: "#C2410C",
      position: TOP,
      pop: true,
    }),
  },
  {
    name: "Low Caps",
    summary: "Big bold capitals low in the frame, the word being said in yellow.",
    whenToUse: "Short clips where the face fills the top of the frame.",
    tags: ["capitals", "bold", "highlight", "short-form"],
    look: look("highlight", {
      font_size: 96,
      bold: true,
      all_caps: true,
      max_words_per_line: 3,
      word_color: "#FDF018",
      shadow_offset: 3,
    }),
  },
  {
    name: "Serif Card",
    summary: "White serif on a dark card, the word being said in coral.",
    whenToUse: "Essays, reflections and quote-led videos.",
    tags: ["serif", "box", "editorial"],
    look: look("highlight", {
      font_family: "Playfair Display",
      font_size: 72,
      max_words_per_line: 8,
      word_color: "#FF5A4F",
      box: true,
      box_color: "#0E0C0C",
    }),
  },
  {
    name: "Chalk",
    summary: "Hand-written chalk-white words at the top.",
    whenToUse: "Teaching, sketch-style and casual explainers.",
    tags: ["handwritten", "top", "casual"],
    look: look("classic", {
      font_family: "Permanent Marker",
      font_size: 110,
      max_words_per_line: 5,
      line_color: "#F2EEE6",
      shadow_offset: 2,
      position: TOP,
    }),
  },
  {
    name: "Light Chip",
    summary: "A light chip behind the words, which turn from grey to black as they are said.",
    whenToUse: "Bright, minimal brands and product clips.",
    tags: ["box", "light", "minimal"],
    look: look("karaoke", {
      font_size: 56,
      bold: true,
      max_words_per_line: 3,
      line_color: "#8A8A8A",
      word_color: "#111111",
      box: true,
      box_color: "#F6F6F4",
    }),
  },
  {
    name: "Arthouse",
    summary: "Small serif capitals low in the frame, like a film trailer's subtitles.",
    whenToUse: "Cinematic, moody and documentary-style videos.",
    tags: ["serif", "small", "cinematic", "quiet"],
    look: look("classic", {
      font_family: "Libre Baskerville",
      font_size: 42,
      all_caps: true,
      max_words_per_line: 6,
      line_color: "#EFE9DD",
      shadow_offset: 2,
    }),
  },
  {
    name: "Cover Line",
    summary: "Small, light capitals, like a magazine cover line.",
    whenToUse: "Fashion, design and premium brands.",
    tags: ["capitals", "small", "premium"],
    look: look("classic", {
      font_size: 60,
      all_caps: true,
      max_words_per_line: 4,
      line_color: "#F6F1E7",
      shadow_offset: 2,
    }),
  },
  {
    name: "Downbeat",
    summary: "One giant condensed word at a time in the middle, popping in on the beat.",
    whenToUse: "Music, hype edits and fast cuts.",
    tags: ["one word", "condensed", "huge", "pop", "music"],
    look: look("word_by_word", {
      font_family: "Oswald",
      font_size: 180,
      bold: true,
      all_caps: true,
      outline_width: 4,
      outline_color: "#000000",
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Big Yellow",
    summary: "Two condensed yellow capitals at a time, with a black outline.",
    whenToUse: "Bold short-form clips and reactions.",
    tags: ["condensed", "capitals", "yellow", "short-form"],
    look: look("classic", {
      font_family: "Oswald",
      font_size: 150,
      bold: true,
      all_caps: true,
      max_words_per_line: 2,
      line_color: "#E8E22E",
      outline_width: 4,
      outline_color: "#000000",
    }),
  },
  {
    name: "Red Keyword",
    summary: "Bold lowercase lines, the word being said in red.",
    whenToUse: "News-style explainers and opinion clips.",
    tags: ["lowercase", "highlight", "red", "editorial"],
    look: look("highlight", {
      font_size: 64,
      bold: true,
      max_words_per_line: 4,
      word_color: "#D81B22",
      shadow_offset: 2,
    }),
  },
  {
    name: "Flip",
    summary: "Bold lowercase lines that pop in, the word being said in soft yellow.",
    whenToUse: "Friendly short-form clips.",
    tags: ["lowercase", "highlight", "pop"],
    look: look("highlight", {
      font_size: 72,
      bold: true,
      max_words_per_line: 4,
      word_color: "#FFE066",
      outline_width: 3,
      outline_color: "#000000",
      pop: true,
    }),
  },
  {
    name: "Frosted Pill",
    summary: "Soft lowercase on a smoky pill, upcoming words dim until they are said.",
    whenToUse: "Calm tech, product and lifestyle videos.",
    tags: ["box", "lowercase", "dimmed", "calm"],
    look: look("karaoke", {
      font_size: 60,
      max_words_per_line: 6,
      line_color: "#8E898B",
      word_color: "#F4EFF1",
      box: true,
      box_color: "#3A3A3E",
    }),
  },
  {
    name: "Glide",
    summary: "Bold lines in the middle, the word being said in lemon.",
    whenToUse: "Explainers where the speaker sits low in the frame.",
    tags: ["highlight", "middle", "bold"],
    look: look("highlight", {
      font_size: 64,
      bold: true,
      max_words_per_line: 5,
      word_color: "#F5F258",
      outline_width: 2,
      outline_color: "#000000",
      position: MIDDLE,
    }),
  },
  {
    name: "One Serif Word",
    summary: "One yellow serif word at a time, low in the frame.",
    whenToUse: "Slow, poetic and reflective clips.",
    tags: ["one word", "serif", "poetic"],
    look: look("word_by_word", {
      font_family: "Playfair Display",
      font_size: 110,
      line_color: "#F4EF36",
      shadow_offset: 2,
    }),
  },
  {
    name: "Marker",
    summary: "Bold capitals in the middle, the word being said in bright green.",
    whenToUse: "Short-form clips with high energy.",
    tags: ["capitals", "highlight", "green", "short-form"],
    look: look("highlight", {
      font_size: 76,
      bold: true,
      all_caps: true,
      max_words_per_line: 4,
      word_color: "#45F715",
      shadow_offset: 2,
      position: MIDDLE,
    }),
  },
  {
    name: "Hype",
    summary: "Bold lines that pop in, the word being said in gold, with a heavy outline.",
    whenToUse: "Hype clips, sport and gaming.",
    tags: ["highlight", "pop", "energy", "gaming"],
    look: look("highlight", {
      font_size: 72,
      bold: true,
      max_words_per_line: 5,
      word_color: "#FCD402",
      outline_width: 4,
      outline_color: "#000000",
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Bounce Caps",
    summary: "Round heavy capitals that pop in on a hard shadow, the word being said in yellow.",
    whenToUse: "Playful clips, kids' content and memes.",
    tags: ["capitals", "playful", "pop", "shadow"],
    look: look("highlight", {
      font_family: "Luckiest Guy",
      font_size: 100,
      all_caps: true,
      max_words_per_line: 5,
      word_color: "#FEFA1D",
      outline_width: 6,
      outline_color: "#000000",
      shadow_offset: 5,
      pop: true,
    }),
  },
  {
    name: "Soft Karaoke",
    summary: "The whole line shows dim and each word turns solid white as it is said.",
    whenToUse: "Interviews and podcasts, where captions should stay calm.",
    tags: ["karaoke", "dimmed", "calm"],
    look: look("karaoke", {
      font_size: 70,
      max_words_per_line: 8,
      line_color: "#A9A9A9",
      word_color: "#FFFFFF",
      shadow_offset: 2,
    }),
  },
  {
    name: "Keyword",
    summary: "Small lowercase words in the middle, the word being said in pale lime.",
    whenToUse: "Clean talking-head videos with space around the speaker.",
    tags: ["lowercase", "highlight", "minimal"],
    look: look("highlight", {
      font_size: 56,
      max_words_per_line: 4,
      line_color: "#F2F4EE",
      word_color: "#D6FCA5",
      shadow_offset: 2,
      position: MIDDLE,
    }),
  },
  {
    name: "Magazine",
    summary: "Bold white lines, the word being said in cream.",
    whenToUse: "Polished interviews and features.",
    tags: ["highlight", "bold", "editorial"],
    look: look("highlight", {
      font_size: 74,
      bold: true,
      max_words_per_line: 6,
      word_color: "#FFE9A8",
      shadow_offset: 2,
    }),
  },
  {
    name: "Newsroom",
    summary: "Bold yellow lines with every word on screen, the word being said in white.",
    whenToUse: "News explainers and commentary.",
    tags: ["highlight", "yellow", "news"],
    look: look("highlight", {
      font_size: 70,
      bold: true,
      max_words_per_line: 8,
      line_color: "#FFE14D",
      word_color: "#FFFFFF",
      outline_width: 3,
      outline_color: "#000000",
    }),
  },
  {
    name: "Big Number",
    summary: "Bold capitals with a soft outline, the word being said in soft yellow.",
    whenToUse: "Stats, prices and list clips.",
    tags: ["capitals", "highlight", "stats"],
    look: look("highlight", {
      font_size: 80,
      bold: true,
      all_caps: true,
      max_words_per_line: 4,
      word_color: "#FFE066",
      outline_width: 2,
      outline_color: "#000000",
    }),
  },
  {
    name: "Hollow Word",
    summary: "One giant white word at a time with a thick outline, in the middle.",
    whenToUse: "Hooks and title moments.",
    tags: ["one word", "outline", "huge"],
    look: look("word_by_word", {
      font_size: 160,
      bold: true,
      all_caps: true,
      outline_width: 6,
      outline_color: "#000000",
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Poster",
    summary: "Small, light capitals low in the frame, like a film poster.",
    whenToUse: "Brand films and premium promos.",
    tags: ["capitals", "small", "premium"],
    look: look("classic", {
      font_size: 56,
      all_caps: true,
      max_words_per_line: 4,
      line_color: "#F4F1EA",
      shadow_offset: 2,
    }),
  },
  {
    name: "Lime Punch",
    summary: "Heavy capitals that pop in with a thick outline, the word being said in lime.",
    whenToUse: "The short-form creator look: hooks, tips and reactions.",
    tags: ["capitals", "highlight", "pop", "short-form", "creator"],
    look: look("highlight", {
      font_family: "The Bold Font",
      font_size: 104,
      all_caps: true,
      max_words_per_line: 4,
      word_color: "#C8FF2E",
      outline_width: 7,
      outline_color: "#000000",
      shadow_offset: 3,
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Quiet",
    summary: "Lowercase lines with a soft shadow and no box.",
    whenToUse: "Premium brand films and calm interviews.",
    tags: ["lowercase", "quiet", "premium"],
    look: look("classic", {
      font_size: 60,
      max_words_per_line: 8,
      shadow_offset: 3,
    }),
  },
  {
    name: "Rise",
    summary: "Bold lowercase lines that pop in, the word being said in soft yellow.",
    whenToUse: "Friendly explainers and tutorials.",
    tags: ["lowercase", "highlight", "pop"],
    look: look("highlight", {
      font_size: 56,
      bold: true,
      max_words_per_line: 4,
      word_color: "#FFE066",
      shadow_offset: 2,
      pop: true,
    }),
  },
  {
    name: "Bold Serif",
    summary: "Big bold white serif lines in the middle.",
    whenToUse: "Statements, quotes and story clips.",
    tags: ["serif", "bold", "middle"],
    look: look("classic", {
      font_family: "Playfair Display",
      font_size: 110,
      bold: true,
      max_words_per_line: 4,
      shadow_offset: 3,
      position: MIDDLE,
    }),
  },
  {
    name: "Blue Serif",
    summary: "Big bold serif lines in bright blue, in the middle.",
    whenToUse: "Tech and finance brands with blue colours.",
    tags: ["serif", "bold", "blue"],
    look: look("classic", {
      font_family: "Playfair Display",
      font_size: 106,
      bold: true,
      max_words_per_line: 4,
      line_color: "#05B2FA",
      shadow_offset: 2,
      position: MIDDLE,
    }),
  },
  {
    name: "Lyric Wipe",
    summary: "Lyric lines on a black band that fill with violet as they are sung.",
    whenToUse: "Music videos, lyric clips and sing-alongs.",
    tags: ["karaoke", "music", "box", "lyrics"],
    look: look("karaoke", {
      font_size: 90,
      max_words_per_line: 6,
      line_color: "#F4F1EA",
      word_color: "#B49BFF",
      box: true,
      box_color: "#0B0B0D",
      position: MIDDLE,
    }),
  },
  {
    name: "Top Split",
    summary: "Bold lowercase lines at the top, the word being said in soft yellow.",
    whenToUse: "Clips where the bottom of the frame is busy.",
    tags: ["lowercase", "highlight", "top"],
    look: look("highlight", {
      font_size: 76,
      bold: true,
      max_words_per_line: 4,
      word_color: "#FFE066",
      outline_width: 2,
      outline_color: "#000000",
      position: TOP,
    }),
  },
  {
    name: "Word Pile",
    summary: "Heavy lines that pop in, the word being said in yellow.",
    whenToUse: "Energetic short-form clips.",
    tags: ["highlight", "pop", "energy"],
    look: look("highlight", {
      font_size: 84,
      bold: true,
      max_words_per_line: 6,
      word_color: "#FFE500",
      outline_width: 3,
      outline_color: "#000000",
      position: MIDDLE,
      pop: true,
    }),
  },
  {
    name: "Pink Bubbles",
    summary: "Words on pink bubbles like text messages, dark until they are said, then white.",
    whenToUse: "Chatty, playful and relationship content.",
    tags: ["box", "pink", "playful", "karaoke"],
    look: look("karaoke", {
      font_size: 68,
      bold: true,
      max_words_per_line: 7,
      line_color: "#3B0A24",
      word_color: "#FFFFFF",
      box: true,
      box_color: "#FF7AB6",
      position: MIDDLE,
    }),
  },
  {
    name: "Terminal",
    summary: "Green lowercase lines on a near-black strip, like a code terminal.",
    whenToUse: "Coding, tech and hacker-style clips.",
    tags: ["box", "green", "tech"],
    look: look("classic", {
      font_family: "Roboto",
      font_size: 64,
      max_words_per_line: 6,
      line_color: "#35E066",
      box: true,
      box_color: "#06140A",
    }),
  },
  {
    name: "Yellow Label",
    summary: "Black words on a hard yellow label, the word being said in hot pink.",
    whenToUse: "Bold, graphic brands and tips clips.",
    tags: ["box", "yellow", "graphic"],
    look: look("highlight", {
      font_size: 60,
      bold: true,
      max_words_per_line: 4,
      line_color: "#111111",
      word_color: "#F60069",
      box: true,
      box_color: "#FFE14D",
      position: MIDDLE,
    }),
  },
  {
    name: "Title Card",
    summary: "Large lines at the top, the word being said in warm gold.",
    whenToUse: "Opening lines and section titles.",
    tags: ["top", "highlight", "title"],
    look: look("highlight", {
      font_size: 84,
      max_words_per_line: 4,
      word_color: "#FFC94D",
      shadow_offset: 2,
      position: TOP,
    }),
  },
  {
    name: "Gold Whisper",
    summary: "Lowercase gold lines, the word being said in white.",
    whenToUse: "Soft, warm talking-head videos.",
    tags: ["lowercase", "gold", "soft"],
    look: look("highlight", {
      font_size: 80,
      max_words_per_line: 4,
      line_color: "#F0D530",
      word_color: "#FFFFFF",
      shadow_offset: 2,
    }),
  },
];

/** The more caption styles, by name, for kits. */
export const MORE_CAPTION_STYLES: { name: string; look: CaptionLook }[] = ROWS.map((row) => ({
  name: row.name,
  look: row.look,
}));

/** The more caption styles as library entries, beside Takewon's own. */
export const BUILTIN_MORE_CAPTION_STYLES: StyleEntry[] = ROWS.map((row) => ({
  id: captionStyleId(row.name),
  kind: "caption_look",
  name: row.name,
  summary: row.summary,
  whenToUse: row.whenToUse,
  whenNotTo: "",
  group: "More caption styles",
  tags: ["captions", ...row.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { look: row.look, name: row.name },
}));
