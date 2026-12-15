import { categoryTitle } from "@convex/lib/supportCategories";

import { CAROUSEL_LAYOUTS } from "@takewon/step-catalog";
import { count, fileName, folderText, isText, typeTitle } from "./tool-text";

/**
 * What the agent's dashboard tools are doing, in plain words. The chat shows these in
 * place of tool names and raw settings, both while a tool runs and when it asks first.
 */
type ToolWords = {
  /** What the tool is doing, e.g. "Changing the automation". */
  title: string;
  /** The question on the card that asks first. */
  question: string;
  /** What exactly it would do, one line each. */
  lines: string[];
};

type Args = Record<string, unknown> | undefined;

type Change = Record<string, unknown>;

const triggerTitle = (change: Change) =>
  typeTitle((change.trigger as { kind?: unknown } | undefined)?.kind);

/** One line per kind of change; "tidy" only moves steps on the canvas, so it gets none. */
const CHANGE_LINES: Record<string, (change: Change) => string | null> = {
  add: (change) =>
    `Add the step "${typeof change.label === "string" ? change.label : typeTitle(change.type)}"`,
  remove: (change) =>
    `Remove ${count(Array.isArray(change.ids) ? change.ids.length : 1, "step", "steps")}`,
  connect: () => "Join two steps",
  disconnect: () => "Take away the line between two steps",
  set: (change) =>
    `Change ${count(Object.keys((change.settings as object | undefined) ?? {}).length, "setting", "settings")} of a step`,
  use: () => "Choose which file a step works on",
  rename: (change) =>
    typeof change.label === "string" ? `Rename a step to "${change.label}"` : "Rename a step",
  meet: () => "Choose how files meet at a step",
  trigger: (change) => `Start it with: ${triggerTitle(change)}`,
  addTrigger: (change) => `Also start it with: ${triggerTitle(change)}`,
  removeTrigger: () => "Remove a trigger",
  name: (change) =>
    typeof change.name === "string"
      ? `Rename the automation to "${change.name}"`
      : "Rename the automation",
  tidy: () => null,
};

function changeLine(change: Change): string | null {
  const line = typeof change.op === "string" ? CHANGE_LINES[change.op] : undefined;
  return line ? line(change) : "Make a change";
}

const KIND_LABELS: Record<string, string> = {
  client: "client work",
  ugc: "UGC and ads",
  own: "your own content",
  quick: "a quick personal job",
};

/** Who a workflow is for: its name, kind and client. */
function workflowWhoLines(given: Args): string[] {
  const lines: string[] = [];
  if (isText(given?.name)) lines.push(`Called "${given.name}"`);
  if (isText(given?.kind) && KIND_LABELS[given.kind]) lines.push(`For ${KIND_LABELS[given.kind]}`);
  if (given?.clientId === null) lines.push("For your team, not a client");
  else if (isText(given?.clientId)) lines.push("For one of your clients");
  return lines;
}

function reviewOnLine(on: unknown): string | null {
  if (on === false) return "No review: the files go out as soon as they are made";
  return on === true ? "One review just before the last files go out" : null;
}

function reviewersLine(reviewers: unknown): string | null {
  if (!Array.isArray(reviewers)) return null;
  return reviewers.length === 0
    ? "Anyone on the team can approve"
    : `${count(reviewers.length, "person", "people")} picked to approve`;
}

function timeLimitLine(review: Record<string, unknown>): string | null {
  if (typeof review.timeLimit !== "number") return null;
  if (review.timeLimit <= 0) return "Waits until someone decides";
  const unit = isText(review.timeLimitUnit) ? review.timeLimitUnit : "hours";
  return `Decides by itself after ${review.timeLimit} ${unit}`;
}

/** What a workflow set-up would change, one line each. */
function workflowLines(given: Args): string[] {
  const review = (given?.review ?? {}) as Record<string, unknown>;
  const lines = [
    ...workflowWhoLines(given),
    ...[reviewOnLine(review.on), reviewersLine(review.reviewers), timeLimitLine(review)].filter(
      (line): line is string => line !== null,
    ),
  ];
  return lines.length > 0 ? lines : ["Its automations become one workflow with one review"];
}

const PACE_WORDS: Record<string, string> = {
  gentle: "Gentle cuts that keep breaths",
  normal: "Normal cuts",
  tight: "Tight cuts",
  tightest: "The tightest cuts",
};

/** What a drafted edit style does, one short line per part the agent chose. */
function editStyleLines(given: Args): string[] {
  if (!given) return [];
  const lines: string[] = [];
  if (isText(given.pace) && PACE_WORDS[given.pace]) lines.push(PACE_WORDS[given.pace]!);
  if (isText(given.captions)) {
    const captions = given.captions.toLowerCase();
    lines.push(
      captions === "none"
        ? "No captions"
        : captions === "team"
          ? "Your team's captions"
          : `${given.captions} captions`,
    );
  }
  if (isText(given.graphics) && given.graphics.toLowerCase() !== "none") {
    const slug = given.graphics.split("/").at(-1)!;
    lines.push(`Motion graphics: ${slug.replace(/-/g, " ")}`);
  }
  if (isText(given.broll) && given.broll !== "none") lines.push(`B-Roll: ${given.broll}`);
  if (given.music === true) lines.push("A music bed");
  return lines;
}

/** What the agent is doing with a tool that only reads, by the tool's name. */
const READING: Record<string, string> = {
  dash_overview: "Looking at your automations",
  describe_automation: "Reading the automation",
  list_step_types: "Checking the steps available",
  motion_guide: "Checking the motion graphics styles",
  list_uploads: "Looking at your uploads",
  check_run: "Checking how the run went",
  list_runs: "Looking at recent runs",
  check_job: "Checking how the step went",
  computer_status: "Checking this computer",
  describe_workflow: "Reading the workflow",
  read_storyboard: "Reading the storyboard",
  check_carousel: "Checking the carousel",
  get_style: "Reading an effect",
  check_style_preview: "Checking the effect's preview",
  team_agent_draft: "Reading your team's skills",
};

/** What the agent asks to do with a tool that changes something, by the tool's name. */
const ASKING: Record<string, (given: Args) => ToolWords> = {
  platform_guide: (given) => {
    const asked = Array.isArray(given?.platforms) ? given.platforms.filter(isText) : [];
    return {
      title: asked.length
        ? `Checking what ${listWords(asked)} ${asked.length === 1 ? "takes" : "take"}`
        : "Checking what each platform takes",
      question: "",
      lines: [],
    };
  },
  change_automation: (given) => {
    const changes = Array.isArray(given?.operations) ? given.operations : [];
    const lines = changes
      .map((change) => changeLine((change ?? {}) as Record<string, unknown>))
      .filter((line): line is string => line !== null);
    return {
      title: "Changing the automation",
      question: "Make these changes?",
      lines: lines.length > 0 ? lines : ["Tidy the canvas"],
    };
  },
  create_automation: (given) => ({
    title: "Making a new automation",
    question: "Make a new automation?",
    lines: [
      typeof given?.name === "string" ? `Called "${given.name}", switched off` : "Switched off",
    ],
  }),
  try_automation: () => ({
    title: "Trying the automation",
    question: "Try this automation on a file?",
    lines: [
      "It runs the real steps, so it takes a while.",
      "It runs whether or not the automation is switched on.",
    ],
  }),
  try_team_step: (given) => {
    const step = (given?.step ?? {}) as { title?: unknown };
    return {
      title: "Trying a new step",
      question: "Try this step on a file?",
      lines: [
        isText(step.title) ? `"${step.title}"` : "A step written for you",
        "It runs once, so it takes a moment.",
      ],
    };
  },
  save_team_step: (given) => {
    const step = (given?.step ?? {}) as { title?: unknown; blanks?: unknown };
    const settings = Array.isArray(step.blanks)
      ? (step.blanks as { label?: unknown }[]).map((blank) => blank.label).filter(isText)
      : [];
    return {
      title: given?.stepId ? "Changing your team's step" : "Saving a step for your team",
      question: given?.stepId ? "Change this step?" : "Add this step to your team's steps?",
      lines: [
        isText(step.title) ? `"${step.title}"` : "A step written for you",
        settings.length ? `Settings: ${settings.join(", ")}` : "No settings to fill in",
        "Each run follows the same settings, with no AI.",
      ],
    };
  },
  list_folder: (given) => ({
    title: folderText(given?.folder)
      ? `Looking in ${folderText(given?.folder)}`
      : "Looking at your files",
    question: "",
    lines: [],
  }),
  make_folder: (given) => ({
    title: "Making a folder",
    question: "Make this folder?",
    lines: [folderText(given?.path) || "A new folder", "Folders above it are made too if missing."],
  }),
  move_files: (given) => {
    const keys = Array.isArray(given?.keys) ? given.keys.filter(isText) : [];
    const into = folderText(given?.toFolder) || "the top of your storage";
    return {
      title: "Moving files",
      question: keys.length === 1 ? "Move this file?" : "Move these files?",
      lines: [
        ...keys.slice(0, 5).map(fileName),
        ...(keys.length > 5 ? [`and ${keys.length - 5} more`] : []),
        `Into ${into}`,
      ],
    };
  },
  computer_choose_files: (given) => ({
    title: "Choosing files on this computer",
    question: "Open your file picker?",
    lines: [
      "You choose which files to send. Nothing else on this computer is read.",
      `They go to ${isText(given?.folder) ? `Uploads/${given.folder.replace(/^Uploads\/?/i, "")}` : "Uploads"}.`,
    ],
  }),
  computer_watch_folder: () => ({
    title: "Choosing a folder on this computer",
    question: "Open your folder picker?",
    lines: [
      "New files in the folder you choose start this automation while the desktop app is open.",
    ],
  }),
  computer_save_for_editor: (given) => {
    const editor = EDITOR_NAMES[String(given?.open)];
    return {
      title: "Saving files to this computer",
      question: editor
        ? `Save this run and open it in ${editor}?`
        : "Save this run to this computer?",
      lines: [
        "The timelines, the original recording and the finished clips go in one folder in Videos/Takewon.",
        ...(editor ? [`Then the timeline opens in ${editor}.`] : []),
      ],
    };
  },
  computer_open_saved: (given) => ({
    title: given?.show ? "Showing a file" : "Opening a file",
    question: given?.show ? "Show this file in its folder?" : "Open this file?",
    lines: [
      isText(given?.path)
        ? (given.path.split(/[\\/]/).pop() ?? given.path)
        : "A file takewon saved",
    ],
  }),
  ask_for_help: (given) => ({
    title: "Asking support",
    question: "Send this to support?",
    lines: [
      ...(isText(given?.subject) ? [given.subject] : []),
      ...(isText(given?.category) && categoryTitle(given.category)
        ? [`About: ${categoryTitle(given.category)}`]
        : []),
    ],
  }),
  rename_file: (given) => ({
    title: "Renaming a file",
    question: "Rename this file?",
    lines: [
      `${isText(given?.key) ? fileName(given.key) : "The file"} becomes "${isText(given?.name) ? given.name : ""}"`,
    ],
  }),
  set_up_workflow: (given) => ({
    title: "Setting up the workflow",
    question: "Set up this workflow?",
    lines: workflowLines(given),
  }),
  switch_workflow: (given) => ({
    title: given?.on ? "Switching the workflow on" : "Switching the workflow off",
    question: given?.on ? "Switch this whole workflow on?" : "Switch this whole workflow off?",
    lines: [
      given?.on
        ? "Every automation in it will then start by itself, with nobody logged in."
        : "None of its automations will start by themselves.",
    ],
  }),
  switch_automation: (given) => ({
    title: given?.on ? "Switching the automation on" : "Switching the automation off",
    question: given?.on ? "Switch this automation on?" : "Switch this automation off?",
    lines: [
      given?.on
        ? "It will then start by itself, with nobody logged in."
        : "It will stop starting by itself.",
    ],
  }),
  search_styles: (given) => ({
    title: isText(given?.query)
      ? `Looking for "${given.query}" in your Style Library`
      : "Looking in your Style Library",
    question: "",
    lines: [],
  }),
  draft_style: (given) => ({
    title: "Drafting a new effect",
    question: "Save this effect as a draft?",
    lines: [
      isText(given?.name) ? `"${given.name}", a new motion graphic` : "A new motion graphic",
      given?.for === "me"
        ? "Just for you, until you approve it on the Effects page"
        : "On the Effects page, waiting for a team owner or admin to approve it",
    ],
  }),
  draft_edit_style: (given) => ({
    title: "Drafting a new edit style",
    question: "Save this edit style as a draft?",
    lines: [
      isText(given?.name) ? `"${given.name}", a new edit style` : "A new edit style",
      ...editStyleLines(given),
      given?.for === "me"
        ? "Just for you, until you approve it on the Effects page"
        : "On the Effects page, waiting for a team owner or admin to approve it",
    ],
  }),
  preview_style: () => ({
    title: "Previewing an effect on your video",
    question: "Draw this effect on your newest video?",
    lines: [
      "6 seconds of your newest upload, ready in about a minute",
      "Everyone on your team sees it on the effect's page",
    ],
  }),
  write_storyboard: (given) => {
    const script = isText(given?.script) ? given.script : "";
    const takes = script.split("\n").filter((line) => line.trim().startsWith("[")).length;
    return {
      title: "Writing the storyboard",
      question: "Write this storyboard?",
      lines: [
        takes > 0
          ? `${takes} ${takes === 1 ? "take" : "takes"}, in place of what is there`
          : "In place of what is there",
        ...(isText(given?.aspect) ? [`Shaped ${given.aspect}`] : []),
      ],
    };
  },
  storyboard_from_upload: (given) => ({
    title: "Adding the lines said in an upload",
    question: "Add the lines said in this upload to the storyboard?",
    lines: [
      `From ${isText(given?.file) ? given.file : "the upload"}, after the takes already there`,
    ],
  }),
  match_storyboard_takes: (given) => {
    const files = Array.isArray(given?.files) ? given.files.filter(isText) : [];
    return {
      title: "Matching your takes to the lines",
      question: "Put these takes into the storyboard?",
      lines: [
        files.length > 0
          ? `Found by what was said in ${listWords(files)}`
          : "Found by what was said",
        given?.replace
          ? "Lines that have a take get picked again"
          : "Lines that have a take keep it",
      ],
    };
  },
  make_storyboard_video: (given) => ({
    title: "Making the storyboard's video",
    question: "Make the video?",
    lines: [
      isText(given?.chapter) ? `Just the chapter "${given.chapter}"` : "The whole storyboard",
      "Every take in its scene, joined in order and kept in your Library",
    ],
  }),
  skill: (given) => ({
    title: isText(given?.name) ? `Used ${given.name}` : plainTitle("skill"),
    question: "",
    lines: [],
  }),
  save_team_skill: (given) => ({
    title: isText(given?.name)
      ? `Saving skill ${given.name} to your draft`
      : "Saving a skill to your draft",
    question: "",
    lines: [],
  }),
  remove_team_skill: (given) => ({
    title: isText(given?.name)
      ? `Taking ${given.name} out of your draft`
      : "Taking a skill out of your draft",
    question: "",
    lines: [],
  }),
  would_do: (given) => ({
    title: `Would make ${WOULD_MAKE[String(given?.kind)] ?? "something"} (not made while trying)`,
    question: "",
    lines: [],
  }),
  make_carousel: (given) => {
    const count = isText(given?.slides)
      ? given.slides.split(/\n\s*\n|\n-{3,}\n/).filter((block) => block.trim()).length
      : 0;
    return {
      title: "Drawing a carousel",
      question: "Draw this carousel?",
      lines: [
        count > 0 ? `${count} ${count === 1 ? "slide" : "slides"}` : "The slides written for it",
        `${isText(given?.layout) && Object.hasOwn(LOOK_TITLES, given.layout) ? LOOK_TITLES[given.layout] : "Headline"} look, ${given?.size === "1:1" ? "square" : "4:5"}, in your brand`,
        isText(given?.from)
          ? `Kept in your Library with ${given.from}, with a PDF and a zip`
          : "Kept in your Library, with a PDF and a zip",
      ],
    };
  },
};

export function toolWords(name: string | undefined, args: unknown): ToolWords {
  const given = (args && typeof args === "object" ? args : undefined) as Args;
  if (name && Object.hasOwn(READING, name))
    return { title: READING[name], question: "", lines: [] };
  if (name && Object.hasOwn(ASKING, name)) return ASKING[name](given);
  return { title: plainTitle(name), question: "", lines: [] };
}

/** What would_do says it would make, while the agent is being tried. */
const WOULD_MAKE: Record<string, string> = {
  automation: "an automation",
  change: "a change",
  workflow: "a workflow",
  run: "a run",
  folder: "a folder",
  post: "a post",
  other: "something",
};

/**
 * Tools the agent has beyond the dashboard's own: its plan, its notes, schedules, the
 * library, the web and its workspace. Each gets a plain line, never its tool id.
 */
const PLAIN_TITLES: Record<string, string> = {
  task_write: "Planned the steps",
  task_update: "Updated the plan",
  task_complete: "Ticked off a step",
  task_check: "Checked the plan",
  updateWorkingMemory: "Saved a note",
  find_in_library: "Looking in your library",
  library_file: "Looking up a library file",
  knowledge_search: "Searching what I know",
  knowledge_read: "Reading a page of notes",
  knowledge_list: "Looking through my notes",
  knowledge_page: "Writing a page of notes",
  knowledge_note: "Saving a note",
  knowledge_pin: "Keeping a page in mind",
  skill: "Reading up on how to do it",
  skill_search: "Looking through what I know how to do",
  skill_read: "Reading a worked example",
  moments: "Finding the best moments",
  run_on_library_file: "Running an automation on a library file",
  list_schedules: "Looking at your schedules",
  start_schedule: "Setting up a schedule",
  stop_schedule: "Stopping a schedule",
  doltHistory: "Looking at past changes",
  doltQuery: "Looking up saved data",
  doltWrite: "Saving data",
  firecrawl_search: "Searching the web",
  firecrawl_scrape: "Reading a web page",
  firecrawl_map: "Looking through a website",
  firecrawl_crawl: "Reading a website",
  firecrawl_extract: "Picking facts out of a web page",
  getWeather: "Checking the weather",
  searchKnowledge: "Looking it up",
};

/** Families of tools named by what they share, for names not listed above. */
const PLAIN_PREFIXES: [prefix: string, title: string][] = [
  ["browser_", "Using the browser"],
  ["firecrawl_", "Looking on the web"],
  ["mastra_workspace_", "Working on files"],
  ["task_", "Updated the plan"],
  ["subagent", "Asking a helper"],
  ["dolt", "Looking up saved data"],
];

/** A plain line for any tool, so a tool id never reaches the person. */
/** Carousel looks by name, as the layout picker shows them. */
const LOOK_TITLES: Record<string, string> = Object.fromEntries(
  CAROUSEL_LAYOUTS.map((one) => [one.id, one.title]),
);

export function plainTitle(name: string | undefined): string {
  if (!name) return "Working on it";
  if (Object.hasOwn(PLAIN_TITLES, name)) return PLAIN_TITLES[name];
  const family = PLAIN_PREFIXES.find(([prefix]) => name.startsWith(prefix));
  return family ? family[1] : "Working on it";
}

/**
 * What a failed turn says to the person. The raw error can be a whole provider response
 * (the request it sent included), which means nothing to them.
 */
export function errorWords(error: string): string {
  if (/\b(401|403)\b|api[_ -]?key|authentication/i.test(error)) {
    return "The agent could not reach its model: the model key is missing or wrong. Whoever runs the agent server needs to check it.";
  }
  if (/\b(429|529)\b|rate limit|overloaded/i.test(error)) {
    return "The agent's model is busy right now. Wait a minute and send your message again.";
  }
  return "Something went wrong and the agent stopped. Send your message again; if it keeps happening, whoever runs the agent server can see why in its log.";
}

/** The editors a run can be opened in from this computer, by the id the agent passes. */
const EDITOR_NAMES: Record<string, string> = {
  premiere: "Premiere Pro",
  resolve: "DaVinci Resolve",
  finalcut: "Final Cut Pro",
};

/** "TikTok", "TikTok and X", "TikTok, X and LinkedIn". */
function listWords(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
