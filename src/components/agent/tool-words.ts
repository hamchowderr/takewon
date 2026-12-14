import { categoryTitle } from "@convex/lib/supportCategories";
import { getNodeType } from "@takewon/automation-core";
import { CAROUSEL_LAYOUTS } from "@takewon/step-catalog";

/**
 * What the agent's dashboard tools are doing, in plain words. The chat shows these in
 * place of tool names and raw settings, both while a tool runs and when it asks first.
 */
export type ToolWords = {
  /** What the tool is doing, e.g. "Changing the automation". */
  title: string;
  /** The question on the card that asks first. */
  question: string;
  /** What exactly it would do, one line each. */
  lines: string[];
};

type Args = Record<string, unknown> | undefined;

function typeTitle(type: unknown): string {
  if (typeof type !== "string") return "a step";
  return getNodeType(type)?.title ?? getNodeType(`trigger:${type}`)?.title ?? "a step";
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function changeLine(change: Record<string, unknown>): string | null {
  switch (change.op) {
    case "add":
      return `Add the step "${typeof change.label === "string" ? change.label : typeTitle(change.type)}"`;
    case "remove": {
      const ids = Array.isArray(change.ids) ? change.ids.length : 1;
      return `Remove ${count(ids, "step", "steps")}`;
    }
    case "connect":
      return "Join two steps";
    case "disconnect":
      return "Take away the line between two steps";
    case "set": {
      const fields = Object.keys((change.settings as object | undefined) ?? {}).length;
      return `Change ${count(fields, "setting", "settings")} of a step`;
    }
    case "use":
      return "Choose which file a step works on";
    case "rename":
      return typeof change.label === "string"
        ? `Rename a step to "${change.label}"`
        : "Rename a step";
    case "meet":
      return "Choose how files meet at a step";
    case "trigger":
      return `Start it with: ${typeTitle((change.trigger as { kind?: unknown } | undefined)?.kind)}`;
    case "addTrigger":
      return `Also start it with: ${typeTitle((change.trigger as { kind?: unknown } | undefined)?.kind)}`;
    case "removeTrigger":
      return "Remove a trigger";
    case "name":
      return typeof change.name === "string"
        ? `Rename the automation to "${change.name}"`
        : "Rename the automation";
    case "tidy":
      // Only moves steps around on the canvas; not worth a line.
      return null;
    default:
      return "Make a change";
  }
}

const KIND_LABELS: Record<string, string> = {
  client: "client work",
  ugc: "UGC and ads",
  own: "your own content",
  quick: "a quick personal job",
};

/** What a workflow set-up would change, one line each. */
function workflowLines(given: Args): string[] {
  const lines: string[] = [];
  if (isText(given?.name)) lines.push(`Called "${given.name}"`);
  if (isText(given?.kind) && KIND_LABELS[given.kind]) lines.push(`For ${KIND_LABELS[given.kind]}`);
  if (given?.clientId === null) lines.push("For your team, not a client");
  else if (isText(given?.clientId)) lines.push("For one of your clients");
  const review = (given?.review ?? {}) as Record<string, unknown>;
  if (review.on === false) lines.push("No review: the files go out as soon as they are made");
  else if (review.on === true) lines.push("One review just before the last files go out");
  if (Array.isArray(review.reviewers)) {
    lines.push(
      review.reviewers.length === 0
        ? "Anyone on the team can approve"
        : `${count(review.reviewers.length, "person", "people")} picked to approve`,
    );
  }
  if (typeof review.timeLimit === "number") {
    lines.push(
      review.timeLimit > 0
        ? `Decides by itself after ${review.timeLimit} ${isText(review.timeLimitUnit) ? review.timeLimitUnit : "hours"}`
        : "Waits until someone decides",
    );
  }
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

export function toolWords(name: string | undefined, args: unknown): ToolWords {
  const given = (args && typeof args === "object" ? args : undefined) as Args;
  switch (name) {
    case "dash_overview":
      return { title: "Looking at your automations", question: "", lines: [] };
    case "describe_automation":
      return { title: "Reading the automation", question: "", lines: [] };
    case "list_step_types":
      return { title: "Checking the steps available", question: "", lines: [] };
    case "platform_guide": {
      const asked = Array.isArray(given?.platforms) ? given.platforms.filter(isText) : [];
      return {
        title: asked.length
          ? `Checking what ${listWords(asked)} ${asked.length === 1 ? "takes" : "take"}`
          : "Checking what each platform takes",
        question: "",
        lines: [],
      };
    }
    case "motion_guide":
      return { title: "Checking the motion graphics styles", question: "", lines: [] };
    case "change_automation": {
      const changes = Array.isArray(given?.operations) ? given.operations : [];
      const lines = changes
        .map((change) => changeLine((change ?? {}) as Record<string, unknown>))
        .filter((line): line is string => line !== null);
      return {
        title: "Changing the automation",
        question: "Make these changes?",
        lines: lines.length > 0 ? lines : ["Tidy the canvas"],
      };
    }
    case "create_automation":
      return {
        title: "Making a new automation",
        question: "Make a new automation?",
        lines: [
          typeof given?.name === "string" ? `Called "${given.name}", switched off` : "Switched off",
        ],
      };
    case "list_uploads":
      return { title: "Looking at your uploads", question: "", lines: [] };
    case "check_run":
      return { title: "Checking how the run went", question: "", lines: [] };
    case "list_runs":
      return { title: "Looking at recent runs", question: "", lines: [] };
    case "try_automation":
      return {
        title: "Trying the automation",
        question: "Try this automation on a file?",
        lines: [
          "It runs the real steps, so it takes a while.",
          "It runs whether or not the automation is switched on.",
        ],
      };
    case "try_team_step": {
      const step = (given?.step ?? {}) as { title?: unknown };
      return {
        title: "Trying a new step",
        question: "Try this step on a file?",
        lines: [
          isText(step.title) ? `"${step.title}"` : "A step written for you",
          "It runs once, so it takes a moment.",
        ],
      };
    }
    case "check_job":
      return { title: "Checking how the step went", question: "", lines: [] };
    case "save_team_step": {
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
    }
    case "list_folder":
      return {
        title: folderText(given?.folder)
          ? `Looking in ${folderText(given?.folder)}`
          : "Looking at your files",
        question: "",
        lines: [],
      };
    case "make_folder":
      return {
        title: "Making a folder",
        question: "Make this folder?",
        lines: [
          folderText(given?.path) || "A new folder",
          "Folders above it are made too if missing.",
        ],
      };
    case "move_files": {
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
    }
    case "computer_status":
      return { title: "Checking this computer", question: "", lines: [] };
    case "computer_choose_files":
      return {
        title: "Choosing files on this computer",
        question: "Open your file picker?",
        lines: [
          "You choose which files to send. Nothing else on this computer is read.",
          `They go to ${isText(given?.folder) ? `Uploads/${given.folder.replace(/^Uploads\/?/i, "")}` : "Uploads"}.`,
        ],
      };
    case "computer_watch_folder":
      return {
        title: "Choosing a folder on this computer",
        question: "Open your folder picker?",
        lines: [
          "New files in the folder you choose start this automation while the desktop app is open.",
        ],
      };
    case "computer_save_for_editor": {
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
    }
    case "computer_open_saved":
      return {
        title: given?.show ? "Showing a file" : "Opening a file",
        question: given?.show ? "Show this file in its folder?" : "Open this file?",
        lines: [
          isText(given?.path)
            ? (given.path.split(/[\\/]/).pop() ?? given.path)
            : "A file takewon saved",
        ],
      };
    case "ask_for_help":
      return {
        title: "Asking support",
        question: "Send this to support?",
        lines: [
          ...(isText(given?.subject) ? [given.subject] : []),
          ...(isText(given?.category) && categoryTitle(given.category)
            ? [`About: ${categoryTitle(given.category)}`]
            : []),
        ],
      };
    case "rename_file":
      return {
        title: "Renaming a file",
        question: "Rename this file?",
        lines: [
          `${isText(given?.key) ? fileName(given.key) : "The file"} becomes "${isText(given?.name) ? given.name : ""}"`,
        ],
      };
    case "describe_workflow":
      return { title: "Reading the workflow", question: "", lines: [] };
    case "set_up_workflow":
      return {
        title: "Setting up the workflow",
        question: "Set up this workflow?",
        lines: workflowLines(given),
      };
    case "switch_workflow":
      return {
        title: given?.on ? "Switching the workflow on" : "Switching the workflow off",
        question: given?.on ? "Switch this whole workflow on?" : "Switch this whole workflow off?",
        lines: [
          given?.on
            ? "Every automation in it will then start by itself, with nobody logged in."
            : "None of its automations will start by themselves.",
        ],
      };
    case "switch_automation":
      return {
        title: given?.on ? "Switching the automation on" : "Switching the automation off",
        question: given?.on ? "Switch this automation on?" : "Switch this automation off?",
        lines: [
          given?.on
            ? "It will then start by itself, with nobody logged in."
            : "It will stop starting by itself.",
        ],
      };
    case "read_storyboard":
      return { title: "Reading the storyboard", question: "", lines: [] };
    case "check_carousel":
      return { title: "Checking the carousel", question: "", lines: [] };
    case "search_styles":
      return {
        title: isText(given?.query)
          ? `Looking for "${given.query}" in your Style Library`
          : "Looking in your Style Library",
        question: "",
        lines: [],
      };
    case "get_style":
      return { title: "Reading an effect", question: "", lines: [] };
    case "check_style_preview":
      return { title: "Checking the effect's preview", question: "", lines: [] };
    case "draft_style":
      return {
        title: "Drafting a new effect",
        question: "Save this effect as a draft?",
        lines: [
          isText(given?.name) ? `"${given.name}", a new motion graphic` : "A new motion graphic",
          given?.for === "me"
            ? "Just for you, until you approve it on the Effects page"
            : "On the Effects page, waiting for a team owner or admin to approve it",
        ],
      };
    case "draft_edit_style":
      return {
        title: "Drafting a new edit style",
        question: "Save this edit style as a draft?",
        lines: [
          isText(given?.name) ? `"${given.name}", a new edit style` : "A new edit style",
          ...editStyleLines(given),
          given?.for === "me"
            ? "Just for you, until you approve it on the Effects page"
            : "On the Effects page, waiting for a team owner or admin to approve it",
        ],
      };
    case "preview_style":
      return {
        title: "Previewing an effect on your video",
        question: "Draw this effect on your newest video?",
        lines: [
          "6 seconds of your newest upload, ready in about a minute",
          "Everyone on your team sees it on the effect's page",
        ],
      };
    case "write_storyboard": {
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
    }
    case "storyboard_from_upload":
      return {
        title: "Adding the lines said in an upload",
        question: "Add the lines said in this upload to the storyboard?",
        lines: [
          `From ${isText(given?.file) ? given.file : "the upload"}, after the takes already there`,
        ],
      };
    case "match_storyboard_takes": {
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
    }
    case "make_storyboard_video":
      return {
        title: "Making the storyboard's video",
        question: "Make the video?",
        lines: [
          isText(given?.chapter) ? `Just the chapter "${given.chapter}"` : "The whole storyboard",
          "Every take in its scene, joined in order and kept in your Library",
        ],
      };
    case "skill":
      return {
        title: isText(given?.name) ? `Used ${given.name}` : plainTitle(name),
        question: "",
        lines: [],
      };
    case "team_agent_draft":
      return { title: "Reading your team's skills", question: "", lines: [] };
    case "save_team_skill":
      return {
        title: isText(given?.name)
          ? `Saving skill ${given.name} to your draft`
          : "Saving a skill to your draft",
        question: "",
        lines: [],
      };
    case "remove_team_skill":
      return {
        title: isText(given?.name)
          ? `Taking ${given.name} out of your draft`
          : "Taking a skill out of your draft",
        question: "",
        lines: [],
      };
    case "would_do":
      return {
        title: `Would make ${WOULD_MAKE[String(given?.kind)] ?? "something"} (not made while trying)`,
        question: "",
        lines: [],
      };
    case "make_carousel": {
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
    }
    default:
      return { title: plainTitle(name), question: "", lines: [] };
  }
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

/** What the skill check said, in a few words. */
const CHECK_WORDS: Record<string, string> = {
  passed: "check passed",
  warnings: "check found warnings an owner or admin has to accept",
  blocked: "blocked by the check, so it can't be published",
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

/** What came back, for the person: short facts only, never the raw result. */
export function resultWords(name: string | undefined, result: unknown): string[] {
  const value = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  if (name === "dash_overview") {
    const rows = Array.isArray(value.automations) ? value.automations : [];
    if (rows.length === 0) return ["No automations yet."];
    // A count, not one line per automation: a team with twenty would fill the chat.
    const on = rows.filter((row: { on?: boolean }) => row.on).length;
    return [`${count(rows.length, "automation", "automations")}, ${on} on`];
  }
  if (name === "would_do") return isText(value.summary) ? [value.summary] : [];
  if (name === "save_team_skill") {
    if (isText(value.error)) return [value.error];
    const level = CHECK_WORDS[String(value.level)];
    return [`${value.made ? "Made" : "Changed"} in your draft${level ? ` · ${level}` : ""}`];
  }
  if (name === "describe_automation" || name === "change_automation") {
    const problems = Array.isArray(value.problems) ? value.problems : [];
    const lines = problems.map((problem) =>
      typeof problem === "string"
        ? problem
        : String((problem as { message?: unknown }).message ?? ""),
    );
    return lines.filter(Boolean).length > 0
      ? ["Still needed before it can run:", ...lines.filter(Boolean)]
      : ["Nothing is stopping it from running."];
  }
  if (name === "platform_guide") {
    const unknown = Array.isArray(value.unknown) ? value.unknown.filter(isText) : [];
    return unknown.length ? [`Not in the guide: ${unknown.join(", ")}`] : [];
  }
  if (name === "motion_guide") return [];
  if (name === "list_folder") {
    const folders = Array.isArray(value.folders) ? value.folders.length : 0;
    const files = Array.isArray(value.files) ? value.files.length : 0;
    if (folders + files === 0) return ["Nothing here yet."];
    return [
      [
        folders ? count(folders, "folder", "folders") : "",
        files ? count(files, "file", "files") : "",
      ]
        .filter(Boolean)
        .join(", "),
    ];
  }
  if (name === "make_folder") {
    const made = Array.isArray(value.made) ? value.made.filter(isText) : [];
    return made.length ? [`Made ${made.map(folderText).join(", ")}`] : ["It was already there."];
  }
  if (name === "computer_status") {
    return value.connected ? ["The desktop app is connected."] : ["The desktop app is not open."];
  }
  if (name === "computer_choose_files") {
    const sent = Array.isArray(value.sent) ? value.sent.length : 0;
    const failed = Array.isArray(value.failed) ? value.failed.filter(isText) : [];
    return [
      sent ? `Sent ${count(sent, "file", "files")}` : "Nothing was chosen.",
      ...(failed.length ? [`Could not send: ${failed.join(", ")}`] : []),
    ];
  }
  if (name === "computer_save_for_editor" && isText(value.folder)) {
    return [
      `Saved to ${value.folder}`,
      ...(isText(value.opened) ? [`Opened ${value.opened}`] : []),
    ];
  }
  if (name === "ask_for_help" && typeof value.number === "number") {
    return [`Sent as request #${value.number}`];
  }
  if (name === "move_files" && typeof value.moved === "number") {
    return [`Moved ${count(value.moved, "file", "files")}`];
  }
  if (name === "list_uploads") {
    const rows = Array.isArray(value.uploads) ? value.uploads : [];
    return rows.length === 0 ? ["No uploads yet."] : [count(rows.length, "file", "files")];
  }
  if (name === "try_automation" && typeof value.fileName === "string") {
    return [`Started on ${value.fileName}`];
  }
  if (name === "make_carousel" || name === "check_carousel") {
    if (value.status === "done") {
      const files = Array.isArray(value.files) ? value.files.filter(isText) : [];
      return files.length ? [`Drawn as ${files.join(", ")}`] : ["It is drawn."];
    }
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    return ["Drawing."];
  }
  if (name === "search_styles" && typeof value.total === "number") {
    const entries = Array.isArray(value.entries) ? value.entries : [];
    const names = entries
      .map((entry) => (entry as { name?: unknown }).name)
      .filter(isText)
      .slice(0, 5);
    return value.total === 0
      ? ["Nothing matched."]
      : [
          `Found ${count(value.total as number, "match", "matches")}${names.length ? `: ${names.join(", ")}` : ""}`,
        ];
  }
  if ((name === "draft_style" || name === "draft_edit_style") && isText(value.name)) {
    return [`Saved "${value.name}" as a draft`];
  }
  if (name === "preview_style" || name === "check_style_preview") {
    if (value.status === "ready") return [`Ready${isText(value.on) ? `, on ${value.on}` : ""}`];
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    if (value.status === "none") return ["Not previewed yet."];
    return ["Drawing it on your video."];
  }
  if (name === "check_job") {
    if (value.status === "done") {
      const made = Array.isArray(value.made) ? value.made.filter(isText) : [];
      return made.length ? [`Made ${made.join(", ")}`] : ["It finished."];
    }
    if (value.status === "failed") {
      return [`It failed${isText(value.error) ? `: ${String(value.error).slice(0, 200)}` : "."}`];
    }
    return ["Still going."];
  }
  if (name === "save_team_step" && isText(value.title)) {
    return [`"${value.title}" is now in your step list`];
  }
  if (name === "check_run") {
    const steps = (Array.isArray(value.steps) ? value.steps : []) as {
      type?: string;
      name?: string | null;
      status?: string;
      madeCount?: number;
      error?: string | null;
    }[];
    const lines = steps.map((step) => {
      const label = step.name ?? (step.type ? typeTitle(step.type) : "A step");
      if (step.status === "failed") return `${label}: failed${step.error ? `: ${step.error}` : ""}`;
      if (step.status === "done")
        return `${label}: made ${count(step.madeCount ?? 0, "file", "files")}`;
      if (step.status === "waiting_approval") return `${label}: waiting for someone to approve`;
      return `${label}: ${step.status === "running" ? "running" : "not started yet"}`;
    });
    const head =
      value.status === "done"
        ? "The run finished."
        : value.status === "failed"
          ? "The run failed."
          : value.status === "waiting"
            ? "The run is waiting."
            : value.status === "cancelled"
              ? "The run was cancelled."
              : "The run is still going.";
    return [head, ...lines];
  }
  return [];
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

const isText = (item: unknown): item is string => typeof item === "string" && item.length > 0;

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

/** A folder as people write it: "Podcasts/Raw", never with slashes at the ends. */
function folderText(path: unknown): string {
  return isText(path)
    ? path
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean)
        .join("/")
    : "";
}

/** The last part of a storage key: "Podcasts/Raw/ep12.mp4" is "ep12.mp4". */
function fileName(key: string): string {
  return key.split("/").filter(Boolean).pop() ?? key;
}
