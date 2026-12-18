import { CAROUSEL_LAYOUT_IDS, CAROUSEL_LAYOUTS } from "@takewon/step-catalog";
import { MIN_CAROUSEL_SLIDES, CAROUSEL_NODE_MAX, CAROUSEL_DEFAULTS } from "./carousel";
import { PLATFORMS } from "./clips";
import { MAX_MOMENTS, MOMENT_DEFAULTS, MAX_PADDING, MOMENT_EDGES } from "./moments";
import { MAX_CHAPTERS } from "./moments-chapters";
import type { NodeType } from "./registry-types";
import {
  BROLL_OFTEN,
  BROLL_DEFAULTS,
  MIN_BROLL_SECONDS,
  MAX_BROLL_SECONDS,
  MAX_SKIP_OPENING,
  BROLL_LOOKS,
  BROLL_SOURCES,
  BROLL_MATCH,
} from "./broll";
import { SPEAKER_EFFECTS, SPEAKER_EFFECT_STYLES } from "./motion";
import { SPEAKER_EFFECT_GAP } from "./motion-steps";
import { STYLE_BUSY } from "./motion-steps";
import { STYLE_SOUNDS } from "./motion-steps";
import { TEAM_STYLE } from "./motion-steps";
import { MOTION_PRESETS } from "./motion-presets";
import { SOUND_LEVELS } from "./motion-pieces";
import { MOTION_BUSY } from "./motion-pieces";

export const CLIPS: NodeType = {
  type: "clips",
  role: "action",
  group: "ready-made",
  title: "Clips for a platform",
  description:
    "Cuts each video at pauses in speech into clips that fit a platform's length limit, and reframes them for it.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      platform: {
        type: "string",
        enum: PLATFORMS.map((platform) => platform.name),
        default: "Instagram Reels",
        description: "Where the clips will be posted. Sets the longest clip and the frame.",
      },
    },
    required: ["platform"],
  },
  ask: ["platform"],
  automatic: null,
};

export const MOMENTS: NodeType = {
  type: "moments",
  role: "action",
  group: "ready-made",
  title: "Best Moments",
  description:
    "Finds the strongest moments in each video from its transcript and cuts each one as a clip for a platform. Every clip starts and ends on whole words, from the words' own timestamps. The AI only picks, once per video; the cutting is plain editing. Moments already picked from a video are skipped next time, so running it again finds new ones.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      platform: {
        type: "string",
        enum: PLATFORMS.map((platform) => platform.name),
        default: "Instagram Reels",
        description:
          "Where the clips will be posted. Sets the frame and the longest a clip can be.",
      },
      count: {
        type: "number",
        minimum: 1,
        maximum: MAX_MOMENTS,
        default: MOMENT_DEFAULTS.count,
        description: "How many moments to cut from each video, at most.",
      },
      minSeconds: {
        type: "number",
        minimum: 1,
        default: MOMENT_DEFAULTS.minSeconds,
        description: "The shortest a clip can be, in seconds.",
      },
      maxSeconds: {
        type: "number",
        minimum: 1,
        default: MOMENT_DEFAULTS.maxSeconds,
        description: "The longest a clip can be, in seconds. Never more than the platform takes.",
      },
      topics: {
        type: "string",
        default: "",
        description: "Subjects to favour, in plain words. Empty picks from the whole video.",
      },
      lookFor: {
        type: "string",
        default: "",
        description:
          "What makes a good moment for this team, in plain words, such as a strong opinion, a story or a tip that stands on its own.",
      },
      padding: {
        type: "number",
        minimum: 0,
        maximum: MAX_PADDING,
        default: MOMENT_DEFAULTS.padding,
        description:
          "Seconds of room kept before the first word and after the last. Never reaches into the next word.",
      },
      edges: {
        type: "string",
        enum: [...MOMENT_EDGES],
        default: MOMENT_DEFAULTS.edges,
        description:
          "sentence: each clip starts and ends on a whole sentence. word: on the exact words picked.",
      },
      skipPicked: {
        type: "boolean",
        default: MOMENT_DEFAULTS.skipPicked,
        description:
          "Leave out moments already picked from the same video, so a new run finds new ones.",
      },
      skipCrowded: {
        type: "boolean",
        default: MOMENT_DEFAULTS.skipCrowded,
        description:
          "Leave out moments on slides too crowded to read on a phone, for talks and lessons with slides. The toolkit looks at the video every 2 seconds first.",
      },
    },
    required: ["platform"],
  },
  ask: ["platform"],
  automatic: null,
};

export const CAROUSEL: NodeType = {
  type: "carousel",
  role: "action",
  group: "ready-made",
  title: "Carousel From A Video",
  description:
    "AI reads each video's transcript and writes a carousel from what was said: a hook, the points, a list, a quote or a number, then your call to action. The toolkit draws it in the team's brand colour, font and logo: a PNG for each slide for Instagram and one PDF for a LinkedIn document post. Every slide quotes the words it was made from, and one whose words are not in the transcript word for word is left out. Frame Above and Full Bleed put a picture from the video, from the moment it was said, on each slide.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      count: {
        type: "number",
        minimum: MIN_CAROUSEL_SLIDES,
        maximum: CAROUSEL_NODE_MAX,
        default: CAROUSEL_DEFAULTS.count,
        description: "How many slides, the hook and the call to action included.",
      },
      layout: {
        type: "string",
        enum: [...CAROUSEL_LAYOUT_IDS],
        default: CAROUSEL_DEFAULTS.layout,
        description: `How the slides look: ${CAROUSEL_LAYOUTS.map((one) => `${one.id} (${one.title}: ${one.description})`).join(" ")}`,
      },
      size: {
        type: "string",
        enum: ["4:5", "1:1"],
        default: CAROUSEL_DEFAULTS.size,
        description:
          "4:5 is Instagram's tall 1080 by 1350; 1:1 is square. LinkedIn takes the PDF of either.",
      },
      cta: {
        type: "string",
        default: CAROUSEL_DEFAULTS.cta,
        description: "The last slide's words, such as Follow for more. Empty for no last slide.",
      },
      handle: {
        type: "string",
        default: "",
        description:
          'Your handle, such as "@anaruiz", on the foot of each slide and the last slide.',
      },
      name: {
        type: "string",
        default: "",
        description: "Your name, on the foot of each slide and under quotes.",
      },
      lookFor: {
        type: "string",
        default: "",
        description:
          "What the carousel should be about, in plain words, such as the three tips or the story of the launch. Empty uses the strongest points.",
      },
    },
  },
  brand: { color: "color", font: "font", logo: "logo" },
  automatic: null,
};

export const CHAPTERS: NodeType = {
  type: "chapters",
  role: "action",
  group: "ready-made",
  title: "Chapters and show notes",
  description:
    "Groups a long video into chapters by topic, each with a title and a few bullets. Every chapter starts at the start of a sentence, from the transcript's timestamps, the first at 0:00. The run page shows them to copy as YouTube chapters or download as show notes. The video carries on to the next step unchanged.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      count: {
        type: "number",
        minimum: 0,
        maximum: MAX_CHAPTERS,
        default: 0,
        description: "How many chapters at most. 0 lets it decide from the video.",
      },
      bullets: {
        type: "number",
        minimum: 0,
        maximum: 6,
        default: 3,
        description: "How many bullets of show notes under each chapter.",
      },
    },
  },
  automatic: null,
};

export const BROLL: NodeType = {
  type: "broll",
  role: "action",
  group: "video",
  title: "Add B-Roll",
  description:
    "Lays short cutaway footage over each video while the voice carries on, where what is said can be shown: a garage when someone says garage. No AI: footage is matched to the words by a picture model on the team's own toolkit, from the team's Content Library first and then free stock (Pixabay, Pexels). Footage that does not look enough like the words is not used. When a Plan B-Roll step comes before it, it follows that plan instead.",
  takes: "file",
  gives: "file",
  settings: {
    type: "object",
    properties: {
      often: {
        type: "string",
        enum: [...BROLL_OFTEN],
        default: BROLL_DEFAULTS.often,
        description:
          "How many cutaways: light keeps about 15 seconds on the speaker between them, medium about 7, busy about 3.",
      },
      seconds: {
        type: "number",
        minimum: MIN_BROLL_SECONDS,
        maximum: MAX_BROLL_SECONDS,
        default: BROLL_DEFAULTS.seconds,
        description: "How long each cutaway lasts, in seconds.",
      },
      skipOpening: {
        type: "number",
        minimum: 0,
        maximum: MAX_SKIP_OPENING,
        default: BROLL_DEFAULTS.skipOpening,
        description: "Seconds at the start kept on the speaker, so the hook stays on the face.",
      },
      look: {
        type: "string",
        enum: [...BROLL_LOOKS],
        default: BROLL_DEFAULTS.look,
        description:
          "full: the cutaway fills the frame. window: it sits in a box over the speaker.",
      },
      sources: {
        type: "string",
        enum: [...BROLL_SOURCES],
        default: BROLL_DEFAULTS.sources,
        description:
          "Where footage comes from: the team's library and then free stock, the library only, or stock only.",
      },
      match: {
        type: "string",
        enum: [...BROLL_MATCH],
        default: BROLL_DEFAULTS.match,
        description:
          "How closely footage must look like the words to be used. close uses fewer, surer cutaways; loose uses more.",
      },
    },
  },
  automatic: null,
};

export const BROLL_PLAN: NodeType = {
  type: "broll-plan",
  role: "action",
  group: "video",
  title: "Plan B-Roll",
  description:
    "AI reads each video's transcript and says which moments deserve a cutaway and what it should show. Put it before Add B-Roll, which follows the plan; without it, Add B-Roll picks by plain rules. The AI only quotes the words; every quote is found in the transcript word for word. The video carries on unchanged.",
  takes: "file",
  gives: "file",
  settings: {
    type: "object",
    properties: {
      lookFor: {
        type: "string",
        default: "",
        description:
          "What the cutaways should favour, in plain words, such as the product, the places named, or anything with numbers.",
      },
    },
  },
  automatic: null,
};

export const MOTION_PLAN: NodeType = {
  type: "motion-plan",
  role: "action",
  group: "video",
  title: "Plan Motion Graphics",
  description:
    "AI reads each video's transcript and says which motion graphics go where, in the team's style: a keyword as it is said, a number with what it counts, a line worth repeating as a quote card, a card or wipe where the talk moves on, and the sound each one makes. Put it before Add Motion Graphics, which draws the plan; without it, Add Motion Graphics places pieces by plain rules. The AI only quotes the words; every quote is found in the transcript word for word. The video carries on unchanged.",
  takes: "file",
  gives: "file",
  settings: {
    type: "object",
    properties: {
      lookFor: {
        type: "string",
        default: "",
        description:
          "What the graphics should bring out, in plain words, such as the numbers, the product's name, or the strongest lines.",
      },
    },
  },
  automatic: null,
};

export const MOTION: NodeType = {
  type: "motion",
  role: "action",
  group: "video",
  title: "Add Motion Graphics",
  description:
    "Draws designed motion graphics onto each video in the team's style from Settings > Motion: an opening title, the speaker's name, the numbers that are said, a card at each chapter, a follow card at the end, each with its own sound. Placed by plain rules from the transcript, with no AI, unless a Plan Motion Graphics step comes before it. Can put the title and keywords behind the speaker, ring them with a sticker outline, punch in on keywords and numbers, and add speaker effects (echoes, a lineup, a focus pull, layers, a double exposure) on the bigger moments. Put it after Chapters to get chapter cards.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      style: {
        type: "string",
        enum: [TEAM_STYLE, ...MOTION_PRESETS.map((preset) => preset.id)],
        default: TEAM_STYLE,
        description: `The style. ${TEAM_STYLE}: the team's style from Settings > Motion. Or one of the presets: ${MOTION_PRESETS.map((preset) => `${preset.id} (${preset.name})`).join(", ")}.`,
      },
      title: {
        type: "string",
        default: "",
        description: "The opening title. Empty uses the name of the file that started the run.",
      },
      busy: {
        type: "string",
        enum: [STYLE_BUSY, ...MOTION_BUSY],
        default: STYLE_BUSY,
        description: `How many pieces. ${STYLE_BUSY}: as the style says. light, medium or busy.`,
      },
      sounds: {
        type: "string",
        enum: [STYLE_SOUNDS, ...SOUND_LEVELS],
        default: STYLE_SOUNDS,
        description: `How loud each piece's sound is. ${STYLE_SOUNDS}: as the style says. off, light or heavy.`,
      },
      behind: {
        type: "boolean",
        default: false,
        description:
          "Behind the speaker: the opening title becomes big words behind their head, and keyword slams sit behind them too. The speaker is cut out once, with no green screen, and the cut-out is kept with the video.",
      },
      outline: {
        type: "boolean",
        default: false,
        description:
          "A white sticker outline around the speaker while something sits behind them, or for the first seconds when nothing does.",
      },
      punchIns: {
        type: "boolean",
        default: false,
        description: "A quick punch-in on the picture as each keyword or number lands.",
      },
      speakerEffects: {
        type: "boolean",
        default: false,
        description: `Speaker effects on the bigger moments (numbers and quotes, else keywords), at least ${SPEAKER_EFFECT_GAP} seconds apart, taking turns: ${SPEAKER_EFFECTS.map((effect) => `${effect.style} (${effect.title}: ${effect.description})`).join(" ")} Uses the speaker's cut-out, made once and kept.`,
      },
      speakerStyles: {
        type: "array",
        items: { type: "string", enum: [...SPEAKER_EFFECT_STYLES] },
        default: [],
        description: "Which speaker effects take turns. Empty uses all of them.",
      },
    },
  },
  automatic: null,
};

export const SOUND_EFFECTS: NodeType = {
  type: "sound-effects",
  role: "action",
  group: "video",
  title: "Add Sound Effects",
  description:
    "Adds sound effects to each video by plain rules, with no AI: a hit as it opens, a whoosh at each chapter, a pop on the numbers that are said and a chime as it ends. The picture is not changed. Put it after Chapters for the whooshes.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      level: {
        type: "string",
        enum: [TEAM_STYLE, "light", "heavy"],
        default: TEAM_STYLE,
        description: `${TEAM_STYLE}: the level in Settings > Motion. light: a few. heavy: one on every number.`,
      },
    },
  },
  automatic: null,
};
