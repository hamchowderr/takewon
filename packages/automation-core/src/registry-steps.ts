import {
  MAX_AGENT_PROMPT,
  MAX_AGENT_INSTRUCTIONS,
  AGENT_ANSWERS,
  AGENT_STEP_DEFAULTS,
  MAX_AGENT_FIELDS,
  AGENT_FIELD_TYPES,
  AGENT_FILES,
  MIN_AGENT_ROUNDS,
  MAX_AGENT_ROUNDS,
} from "./agent-step";
import { CLEANUP_DEFAULTS, HOOK_MODES, MAX_HOOKS, MAX_JCUT } from "./cleanup";
import { EDIT_STYLE_KIND, EDIT_STRENGTHS } from "./edit-style";
import { FOOTAGE_SHAPES, FOOTAGE_DEFAULTS, FOOTAGE_ACTIONS } from "./footage";
import {
  CHECK_NAMES,
  DEFAULT_CONDITION,
  CHECKS,
  PICTURE_SIZES,
  IF_BRANCHES,
  WAIT_UNITS,
} from "./logic";
import type { NodeType } from "./registry-types";
import { MAX_SUBTITLE_LANGUAGES } from "./translated-captions";
import { LANGUAGES } from "./translation";

export const CLEANUP: NodeType = {
  type: "cleanup",
  role: "action",
  group: "video",
  title: "Clean Up Pauses And Retakes",
  description:
    'Gets a raw recording ready to edit, by plain rules with no AI: long pauses heard by the toolkit\'s silence detection are taken down to a short breath, and a line said more than once is kept only as its last take. When the creator says "hook one", "hook two"… before each opening and "body" before the main part, each hook take comes back as a file of its own with the body as another, kept in hooks and body folders (per creator when one is named), ready for UGC Ad Variants. Optional J-cuts start the sound of each next line a few frames before its picture, and the lip sync of every file is checked at each join against the recording. Put it first, before any editing.',
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      cutPausesOver: {
        type: "number",
        minimum: 0.3,
        maximum: 5,
        default: CLEANUP_DEFAULTS.cutPausesOver,
        description: "Pauses longer than this, in seconds, are taken down.",
      },
      leavePause: {
        type: "number",
        minimum: 0,
        maximum: 1,
        default: CLEANUP_DEFAULTS.leavePause,
        description: "How much of each long pause is left, in seconds, so speech still breathes.",
      },
      retakes: {
        type: "boolean",
        default: CLEANUP_DEFAULTS.retakes,
        description: "Keep only the last take of a line said more than once.",
      },
      hooks: {
        type: "string",
        enum: [...HOOK_MODES],
        default: CLEANUP_DEFAULTS.hooks,
        description:
          "How hook takes are found. said: the creator says hook one, hook two… and body. count: the first hookCount takes, split at pauses of a second or more, are hooks. none: always one video.",
      },
      hookCount: {
        type: "integer",
        minimum: 1,
        maximum: MAX_HOOKS,
        default: CLEANUP_DEFAULTS.hookCount,
        description: "For hooks: count, how many takes at the start are hooks.",
      },
      creator: {
        type: "string",
        default: "",
        description:
          "Who filmed it. Their hook and body files are kept in a folder of their own, such as Jane/hooks.",
      },
      jcut: {
        type: "integer",
        minimum: 0,
        maximum: MAX_JCUT,
        default: CLEANUP_DEFAULTS.jcut,
        description:
          "J-cuts: at every join the next line's sound starts this many frames before its picture, so cuts feel smoother. 0 is off; 4 suits most talking videos. Lip sync is checked at every join either way.",
      },
    },
  },
  automatic: null,
};

export const SUBTITLES: NodeType = {
  type: "subtitles",
  role: "action",
  group: "media",
  title: "Translate Subtitles",
  description:
    "Writes each video's subtitles in other languages, as SRT files to upload beside the video on YouTube and other platforms, where each viewer sees their own language. Uses the words heard in the video (transcribed once and kept) and translates each video into each language once. The files are kept in Files under Subtitles and listed on the run page; the video carries on to the next step unchanged.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      languages: {
        type: "array",
        items: { type: "string", enum: LANGUAGES.map((language) => language.code) },
        minItems: 1,
        maxItems: MAX_SUBTITLE_LANGUAGES,
        default: [],
        description: `The languages to write subtitles in, as codes such as es, ja or pt-BR. Up to ${MAX_SUBTITLE_LANGUAGES}.`,
      },
    },
    required: ["languages"],
  },
  automatic: null,
};

export const FOOTAGE_CHECK: NodeType = {
  type: "footage-check",
  role: "action",
  group: "video",
  title: "Check Footage",
  description:
    "Checks each video before editing, by plain rules on what the toolkit measures, with no AI: the shape it was filmed in, enough pixels, sound that is there, clear and not clipped, no black or frozen picture, and long enough. For a creator's folder it checks every hook, body and ending take. When something is wrong the team is told in the bell and their chat apps, a note is left in the creator's folder, and the run stops before editing (or carries on, if you choose). Put it first.",
  takes: "file",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      shape: {
        type: "string",
        enum: [...FOOTAGE_SHAPES],
        default: FOOTAGE_DEFAULTS.shape,
        description:
          "The shape the footage must be filmed in: vertical, horizontal, square or any.",
      },
      minShortSide: {
        type: "integer",
        minimum: 0,
        maximum: 4320,
        default: FOOTAGE_DEFAULTS.minShortSide,
        description: "The fewest pixels on the short side, such as 1080 for 1080x1920. 0 skips it.",
      },
      minSeconds: {
        type: "number",
        minimum: 0,
        maximum: 600,
        default: FOOTAGE_DEFAULTS.minSeconds,
        description: "The shortest a body or single video may be, in seconds.",
      },
      minTakeSeconds: {
        type: "number",
        minimum: 0,
        maximum: 60,
        default: FOOTAGE_DEFAULTS.minTakeSeconds,
        description: "The shortest a hook or ending take may be, in seconds.",
      },
      quietBelow: {
        type: "number",
        minimum: -70,
        maximum: -10,
        default: FOOTAGE_DEFAULTS.quietBelow,
        description: "Sound quieter than this, in LUFS, is too quiet to use.",
      },
      whenFound: {
        type: "string",
        enum: [...FOOTAGE_ACTIONS],
        default: FOOTAGE_DEFAULTS.whenFound,
        description:
          "stop: the run stops before editing until better footage lands. tell: the team is told and editing goes on.",
      },
    },
  },
  automatic: null,
};

export const IF: NodeType = {
  type: "if",
  role: "action",
  group: "logic",
  title: "If",
  description:
    "Sends each file one of two ways. A file leaves by Yes when it passes a check on its length, type, shape, picture size, sound or what is said in it, and by No when it does not.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      check: {
        type: "string",
        enum: CHECK_NAMES,
        default: DEFAULT_CONDITION.check,
        description: "What to look at on each file.",
      },
      is: {
        type: "string",
        enum: CHECK_NAMES.flatMap((check) => CHECKS[check].choices.map((choice) => choice.value)),
        default: DEFAULT_CONDITION.is,
        description: `What it has to be to leave by Yes. ${CHECK_NAMES.map(
          (check) =>
            `For ${check}: ${CHECKS[check].choices.map((choice) => choice.value).join(", ")}.`,
        ).join(" ")}`,
      },
      value: {
        type: "number",
        exclusiveMinimum: 0,
        default: DEFAULT_CONDITION.value,
        description: `The number to compare against. For length: seconds. For size: pixels on the shorter side (${PICTURE_SIZES.map((size) => size.value).join(", ")}). Not used by the other checks.`,
      },
      text: {
        type: "string",
        description:
          "For words: the words to look for in what is said, matched without regard to capitals. The words come from a Transcribe step before the If; a file nothing transcribed leaves by No. Not used by the other checks.",
      },
    },
    required: ["check", "is"],
  },
  automatic: null,
  branches: [...IF_BRANCHES],
};

export const AGENT: NodeType = {
  type: "agent",
  role: "action",
  group: "logic",
  title: "Agent",
  description:
    "Your team's agent does one job you describe: it picks, writes or decides from the files that reach it, their transcripts and what earlier steps made, following your team's instructions and skills. Its answer goes to the steps after it. It uses AI on every run, so add it only when the job needs judgment that no other step does.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      prompt: {
        type: "string",
        maxLength: MAX_AGENT_PROMPT,
        description:
          "The job for the agent, in plain words. Placeholders such as {{trigger.file_name}} or {{steps.<id>.answer.<name>}} are filled in when the step runs.",
      },
      instructions: {
        type: "string",
        maxLength: MAX_AGENT_INSTRUCTIONS,
        default: "",
        description:
          "Rules for this step only, such as limits on length or what never to pick. Added after the team's own instructions.",
      },
      answer: {
        type: "string",
        enum: [...AGENT_ANSWERS],
        default: AGENT_STEP_DEFAULTS.answer,
        description:
          "What the answer looks like: text, yes-no (with why), pick-files (names of the files that go on, with why) or fields (the named fields below).",
      },
      fields: {
        type: "array",
        maxItems: MAX_AGENT_FIELDS,
        default: [],
        description: "The answer's fields, when answer is fields.",
        items: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description:
                "How later steps read it, as steps.<id>.answer.<name>: lowercase letters, numbers and _.",
            },
            description: { type: "string", description: "What goes in this field." },
            type: {
              type: "string",
              enum: [...AGENT_FIELD_TYPES],
              default: "text",
              description: "The kind of value: text, number, yes-no or a list of text.",
            },
          },
          required: ["name", "description"],
        },
      },
      files: {
        type: "string",
        enum: [...AGENT_FILES],
        default: AGENT_STEP_DEFAULTS.files,
        description:
          "How it works through several files: each (once per file, each with its own answer; later steps read the answer for their own file) or all (one answer for all the files together).",
      },
      maxRounds: {
        type: "number",
        minimum: MIN_AGENT_ROUNDS,
        maximum: MAX_AGENT_ROUNDS,
        default: AGENT_STEP_DEFAULTS.maxRounds,
        description: "Most times the agent may think and act in one run of the step.",
      },
      fallbackModel: {
        type: "string",
        description:
          "A model to try when the team's model fails, such as anthropic/claude-haiku-5-5. Leave empty for none.",
      },
      memory: {
        type: "boolean",
        default: AGENT_STEP_DEFAULTS.memory,
        description:
          "Whether the agent keeps notes and past answers for this automation, so later runs can use them. Test runs read them but add nothing.",
      },
      tools: {
        type: "array",
        // MAX_AGENT_TOOLS in agent-tools.ts, which reads this file.
        maxItems: 10,
        default: [],
        description:
          "Steps the agent may run while it works. Each names the step (type step:<id>), what the agent calls it (name), when to use it (whenToUse), the settings fixed by a person (fixed), the ones the agent decides (decides), most uses in one run (maxUses) and whether a person approves each use first (askFirst).",
        items: {
          type: "object",
          properties: {
            type: {
              type: "string",
              description:
                "The step the agent may run, as step:<id>: any step from the list whose type starts with step:.",
            },
            name: {
              type: "string",
              description:
                "What the agent calls this tool: lowercase letters, numbers and _, starting with a letter, such as trim_video.",
            },
            whenToUse: {
              type: "string",
              description: "When the agent should use this tool, in plain words.",
            },
            fixed: {
              type: "object",
              description: "Settings a person set for this step, which the agent can't change.",
            },
            decides: {
              type: "array",
              items: { type: "string" },
              description:
                "Names of the settings the agent fills in each time it uses the tool. Settings only a person picks (platform, where files go, which automation, edit style) go in fixed.",
            },
            maxUses: { type: "number", description: "Most times the agent may use it in one run." },
            askFirst: {
              type: "boolean",
              description: "Whether a person approves each use before the step runs.",
            },
          },
          required: ["type", "name", "whenToUse"],
        },
      },
    },
    required: ["prompt"],
  },
  automatic: null,
};

export const WAIT: NodeType = {
  type: "wait",
  role: "action",
  group: "logic",
  title: "Wait",
  description:
    "Holds the run for a length of time, then hands the files it was given to the next step. Six days at most.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      amount: {
        type: "number",
        exclusiveMinimum: 0,
        default: 30,
        description: "How many minutes, hours or days to wait.",
      },
      unit: {
        type: "string",
        enum: [...WAIT_UNITS],
        default: "minutes",
        description: "Whether amount counts minutes, hours or days.",
      },
    },
    required: ["amount", "unit"],
  },
  automatic: null,
};

export const SEND: NodeType = {
  type: "send",
  role: "action",
  group: "logic",
  title: "Send to a URL",
  description:
    "Posts the files that reach it, with the run's details, to an address as JSON, such as an n8n webhook, then hands the same files to the next step. The post is signed with the automation's token. If the address does not answer, it is tried three more times.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      url: {
        type: "string",
        format: "uri",
        description: "The http or https address to post to.",
      },
    },
    required: ["url"],
  },
  automatic: null,
  ask: ["url"],
};

export const EDIT_STYLE: NodeType = {
  type: EDIT_STYLE_KIND,
  role: "action",
  group: "ready-made",
  title: "Edit In A Style",
  description:
    "Edits each video in one style from the Effects page: how tightly pauses are cut, the captions, motion graphics, B-Roll, colour and sound. The steps after it follow the style unless you changed a setting on them yourself, and steps for parts the style leaves out are skipped. Your brand kit still gives the colours, fonts, logo and music. Put it straight after the trigger.",
  takes: "files",
  gives: "files",
  settings: {
    type: "object",
    properties: {
      style: {
        type: "string",
        default: "",
        description:
          "The edit style's id, such as builtin:edit_style/boardroom, or a saved style's id. Empty: the steps after it keep their own settings.",
      },
      strength: {
        type: "string",
        enum: [...EDIT_STRENGTHS],
        default: "normal",
        description:
          "light: gentler cuts, fewer graphics and cutaways, quieter sounds. normal: the style as made. strong: tighter cuts, more graphics and cutaways, louder sounds.",
      },
    },
  },
  automatic: null,
  ask: ["style"],
};

export const EXPORT: NodeType = {
  type: "export",
  role: "action",
  group: "ready-made",
  title: "Export for editors",
  description:
    "Makes timeline files that open this run's cuts in Premiere Pro, DaVinci Resolve and Final Cut Pro, with every cut still adjustable. Put it after Clips for a platform or Best Moments. It has nothing to set up: the editors are picked once in Settings. CapCut cannot open a timeline, so it uses the finished clips.",
  takes: "files",
  gives: "files",
  settings: { type: "object", properties: {} },
  automatic: null,
};
