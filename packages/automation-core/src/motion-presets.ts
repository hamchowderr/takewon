import type {
  MotionLook,
  MotionBusy,
  MotionPieceType,
  MotionOpening,
  MotionEnding,
  SoundLevel,
  TitleDesigns,
  SoundSet,
  PresetGroup,
} from "./motion-pieces";

export interface MotionStyle {
  look: MotionLook;
  busy: MotionBusy;
  /** Which pieces are used. */
  pieces: MotionPieceType[];
  opening: MotionOpening;
  ending: MotionEnding;
  sound: SoundLevel;
  /** Whether the AI plan may show things that are typical but not said (a helmet for "gear"). */
  showsUnsaid: boolean;
  /** How lower thirds, titles and chapters are laid out (from a titles kit). Left out: the toolkit's own. */
  designs?: TitleDesigns;
  /** The sounds played in place of the usual ones (from a sound kit). Left out: the usual. */
  soundSet?: SoundSet;
}

export interface MotionPreset {
  id: string;
  name: string;
  group: PresetGroup;
  /** Best for, in a few words. */
  bestFor: string;
  /** How it plans, for the AI plan step. */
  notes: string;
  style: MotionStyle;
}

const preset = (
  id: string,
  name: string,
  group: PresetGroup,
  bestFor: string,
  notes: string,
  style: MotionStyle,
): MotionPreset => ({ id, name, group, bestFor, notes, style });

const ALL_TEXT: MotionPieceType[] = [
  "lower_third",
  "title",
  "keyword",
  "stat",
  "chapter",
  "follow",
];

/** The 18 preset styles from the Motion Graphics Options doc. Names avoid real people. */
export const MOTION_PRESETS: MotionPreset[] = [
  preset(
    "bold-hook",
    "Bold Hook",
    "Bold",
    "Coaching, business and sales clips",
    "A beat every 3 to 5 seconds. Slam the key words, show every number said.",
    {
      look: "bold",
      busy: "busy",
      pieces: ALL_TEXT,
      opening: "title",
      ending: "follow",
      sound: "heavy",
      showsUnsaid: false,
    },
  ),
  preset(
    "big-word",
    "Big Word",
    "Entertainment",
    "Challenges, entertainment and hooks",
    "A beat every 2 to 3 seconds. Big single words, big numbers.",
    {
      look: "bold",
      busy: "busy",
      pieces: ["keyword", "stat", "title", "follow", "transition"],
      opening: "title",
      ending: "follow",
      sound: "heavy",
      showsUnsaid: false,
    },
  ),
  preset(
    "explainer",
    "Explainer",
    "Educational",
    "Education, news and how it works",
    "A graphic every 8 to 10 seconds: names, numbers, chapters and quotes.",
    {
      look: "clean",
      busy: "medium",
      pieces: ["lower_third", "title", "stat", "chapter", "quote", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: true,
    },
  ),
  preset(
    "clean-talking-head",
    "Clean Talking Head",
    "Minimal",
    "Advice and opinion when your face is the brand",
    "Name once, follow card at the end, nothing else.",
    {
      look: "clean",
      busy: "light",
      pieces: ["lower_third", "follow"],
      opening: "none",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "podcast-clip",
    "Podcast Clip",
    "Entertainment",
    "Interviews and podcasts",
    "Speaker names, the episode title and a follow card.",
    {
      look: "bold",
      busy: "light",
      pieces: ["lower_third", "title", "quote", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "split-explain",
    "Split Explain",
    "Educational",
    "News, commentary and reactions",
    "Show what is talked about every 4 to 6 seconds.",
    {
      look: "clean",
      busy: "busy",
      pieces: ["stat", "keyword", "chapter", "quote", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: true,
    },
  ),
  preset(
    "documentary",
    "Documentary",
    "Polished",
    "Stories, interviews and field footage",
    "Few words on screen: names, places and dates only.",
    {
      look: "editorial",
      busy: "light",
      pieces: ["lower_third", "title", "chapter"],
      opening: "title",
      ending: "none",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "tutorial",
    "Tutorial",
    "Educational",
    "Software demos and how-tos",
    "A card at each step and each chapter.",
    {
      look: "clean",
      busy: "medium",
      pieces: ["title", "chapter", "keyword", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "calm-creator",
    "Calm Creator",
    "Educational",
    "Productivity and learning channels",
    "Tidy and calm: chapters, a few numbers, a quote.",
    {
      look: "editorial",
      busy: "medium",
      pieces: ["lower_third", "title", "stat", "chapter", "quote"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: true,
    },
  ),
  preset(
    "premium-cinematic",
    "Premium Cinematic",
    "Polished",
    "High-end personal brands",
    "Few words on screen, big type, cuts on the music.",
    {
      look: "editorial",
      busy: "light",
      pieces: ["title", "quote", "transition"],
      opening: "title",
      ending: "logo",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "cinematic",
    "Cinematic",
    "Polished",
    "Wedding, travel and brand films",
    "Almost no text: a title and the logo.",
    {
      look: "editorial",
      busy: "light",
      pieces: ["title", "transition", "logo"],
      opening: "title",
      ending: "logo",
      sound: "off",
      showsUnsaid: false,
    },
  ),
  preset(
    "soft-lifestyle",
    "Soft Lifestyle",
    "Lifestyle",
    "Beauty, fashion and get ready with me",
    "Gentle and airy: a title, a few words, the handle.",
    {
      look: "clean",
      busy: "light",
      pieces: ["title", "keyword", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "hand-drawn",
    "Hand-Drawn",
    "Educational",
    "Teaching and explaining by sketch",
    "Underline what matters, a card at each idea.",
    {
      look: "editorial",
      busy: "medium",
      pieces: ["title", "keyword", "chapter", "quote"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: true,
    },
  ),
  preset(
    "hype",
    "Hype",
    "Motivation",
    "Sports, gym and gaming",
    "Fast and loud: slams, numbers, transitions.",
    {
      look: "neon",
      busy: "busy",
      pieces: ["keyword", "stat", "title", "transition", "follow"],
      opening: "title",
      ending: "follow",
      sound: "heavy",
      showsUnsaid: false,
    },
  ),
  preset(
    "business-numbers",
    "Business Numbers",
    "Business",
    "Finance and B2B",
    "Every figure said gets a card. Names and chapters too.",
    {
      look: "clean",
      busy: "medium",
      pieces: ["lower_third", "stat", "chapter", "title", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "editorial",
    "Editorial",
    "Polished",
    "Thought leadership and essays",
    "Magazine type: titles, quotes, chapters.",
    {
      look: "editorial",
      busy: "light",
      pieces: ["title", "quote", "chapter", "lower_third"],
      opening: "title",
      ending: "logo",
      sound: "off",
      showsUnsaid: false,
    },
  ),
  preset(
    "retro",
    "Retro",
    "Entertainment",
    "Nostalgia, music and culture",
    "Playful words and titles with a warm feel.",
    {
      look: "bold",
      busy: "medium",
      pieces: ["title", "keyword", "stat", "follow"],
      opening: "title",
      ending: "follow",
      sound: "light",
      showsUnsaid: false,
    },
  ),
  preset(
    "neon",
    "Neon",
    "Entertainment",
    "Gaming, nightlife and tech",
    "Glowing type on dark: slams and numbers.",
    {
      look: "neon",
      busy: "medium",
      pieces: ["title", "keyword", "stat", "follow", "transition"],
      opening: "title",
      ending: "follow",
      sound: "heavy",
      showsUnsaid: false,
    },
  ),
];

export const DEFAULT_PRESET = "clean-talking-head";

export const getPreset = (id: unknown): MotionPreset | undefined =>
  MOTION_PRESETS.find((one) => one.id === id);
