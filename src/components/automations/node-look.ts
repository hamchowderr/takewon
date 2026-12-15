import {
  agentStepSettings,
  carouselNodeSettings,
  type AutomationNode,
  conditionSentence,
  footageCheckSentence,
  getPreset,
  type NodeGroup,
  sendSentence,
  subtitleLanguagesSentence,
  waitSentence,
  approvalShort,
  waitsForRun,
  editStyleSettings,
  STRENGTH_LABELS,
} from "@takewon/automation-core";
import { CAROUSEL_LAYOUTS, getStep, type StepCategory } from "@takewon/step-catalog";
import { builtinEntry } from "@takewon/style-library";
import {
  CalendarClock,
  Languages,
  Clapperboard,
  Clock,
  Code,
  Film,
  FolderInput,
  FolderKanban,
  Hand,
  Layers,
  HardDriveUpload,
  Image as ImageIcon,
  type LucideIcon,
  Music,
  Palette,
  PictureInPicture2,
  Scissors,
  ScissorsLineDashed,
  ScanSearch,
  Send,
  Shapes,
  Signpost,
  Bot,
  Star,
  ListOrdered,
  AudioLines,
  ClipboardList,
  GalleryHorizontal,
  PanelsTopLeft,
  Terminal,
  Upload,
  UserCheck,
  Waypoints,
  Webhook,
  Zap,
  CircleCheckBig,
  Workflow,
} from "lucide-react";
import { type RunTriggerKind, type TriggerKind } from "@/lib/automations";
import { CATEGORY_LABELS } from "@/lib/catalog";
import { STEP_ICONS } from "./step-icons";

export const TRIGGER_ID = "__trigger";

export const CATEGORY_ICONS: Record<StepCategory, LucideIcon> = {
  video: Film,
  audio: Music,
  media: Shapes,
  image: ImageIcon,
  recipe: Layers,
  team: Bot,
  ffmpeg: Terminal,
  code: Code,
  storage: HardDriveUpload,
};

/** The icon each group of the step list is shown with. */
export const GROUP_ICONS: Record<NodeGroup, LucideIcon> = {
  ...CATEGORY_ICONS,
  trigger: Zap,
  "ready-made": Scissors,
  logic: Waypoints,
  people: UserCheck,
};

export const TRIGGER_ICONS: Record<TriggerKind, LucideIcon> = {
  manual: Hand,
  webhook: Webhook,
  schedule: CalendarClock,
  upload: Upload,
  folder: FolderInput,
  finished: CircleCheckBig,
  slot: FolderKanban,
};

export const RUN_TRIGGER_ICONS: Record<RunTriggerKind, LucideIcon> = {
  ...TRIGGER_ICONS,
  automation: Workflow,
};

// One colour per kind of step, so a graph can be read at a glance.
const CATEGORY_TINTS: Record<StepCategory, string> = {
  video: "text-violet-600 dark:text-violet-400",
  audio: "text-sky-600 dark:text-sky-400",
  media: "text-teal-600 dark:text-teal-400",
  image: "text-pink-600 dark:text-pink-400",
  recipe: "text-amber-600 dark:text-amber-400",
  team: "text-fuchsia-600 dark:text-fuchsia-400",
  ffmpeg: "text-slate-600 dark:text-slate-300",
  code: "text-emerald-600 dark:text-emerald-400",
  storage: "text-blue-600 dark:text-blue-400",
};
export const TRIGGER_TINT = "text-rose-600 dark:text-rose-400";
const LOGIC_TINT = "text-indigo-600 dark:text-indigo-400";

/** "Boardroom, Normal": the style an Edit In A Style step uses, and how strongly. */
export function editStyleLine(input: Record<string, unknown> | undefined): string {
  const { style, strength } = editStyleSettings(input ?? {});
  if (!style) return "The upload's or team's style";
  const name = style.startsWith("builtin:") ? builtinEntry(style)?.name : "Saved style";
  return `${name ?? "Style no longer there"}, ${STRENGTH_LABELS[strength]}`;
}

/** The Agent step's line under its name: what it answers with, or what it still needs. */
function agentLine(input: Record<string, unknown>): string {
  const settings = agentStepSettings(input);
  if (!settings.prompt.trim()) return "Needs a prompt";
  if (settings.answer === "yes-no") return "Answers yes or no";
  if (settings.answer === "pick-files") return "Picks files";
  if (settings.answer === "fields") {
    const count = settings.fields.length;
    return `Answers in ${count} field${count === 1 ? "" : "s"}`;
  }
  return "Answers in text";
}

type Look = { icon: LucideIcon; tint: string; kind: string };
type LookedAt = Pick<AutomationNode, "kind" | "stepId" | "input">;

const ORANGE = "text-orange-600 dark:text-orange-400";
const AMBER = "text-amber-600 dark:text-amber-400";

const BROLL_OFTEN: Record<string, string> = { light: "Now and then", busy: "Often" };
const BROLL_FROM: Record<string, string> = { library: "your library", stock: "free stock" };
const CLEANUP_HOOKS: Record<string, string> = {
  none: "One cleaned video",
  count: "First takes are hooks",
};
const SOUND_LEVEL: Record<string, string> = { heavy: "On every number", light: "A few" };

/** A value from a table of words, or the fallback for anything not in it. */
function said(words: Record<string, string>, value: unknown, otherwise: string) {
  const key = String(value);
  return Object.hasOwn(words, key) ? words[key] : otherwise;
}

function momentsLine(input: Record<string, unknown>) {
  if (!input.platform) return "No platform picked";
  return `${Number(input.count) || 5} for ${String(input.platform)}`;
}

function carouselLine(input: Record<string, unknown>) {
  const layout = CAROUSEL_LAYOUTS.find((one) => one.id === carouselNodeSettings(input).layout);
  return `AI writes it, ${layout?.title ?? "Headline"}`;
}

/** Each step kind that is not a catalog step: its icon, colour and second line. */
const KIND_LOOKS: Record<string, (node: LookedAt) => Look> = {
  approval: (node) => ({ icon: UserCheck, tint: AMBER, kind: approvalShort(node.input) }),
  clips: (node) => ({
    icon: Scissors,
    tint: ORANGE,
    kind: String(node.input.platform ?? "No platform picked"),
  }),
  moments: (node) => ({ icon: Star, tint: ORANGE, kind: momentsLine(node.input) }),
  broll: (node) => ({
    icon: PictureInPicture2,
    tint: ORANGE,
    kind: `${said(BROLL_OFTEN, node.input.often, "Regularly")}, from ${said(BROLL_FROM, node.input.sources, "library and stock")}`,
  }),
  "broll-plan": () => ({ icon: Bot, tint: ORANGE, kind: "AI picks the moments" }),
  carousel: (node) => ({ icon: GalleryHorizontal, tint: ORANGE, kind: carouselLine(node.input) }),
  chapters: () => ({ icon: ListOrdered, tint: ORANGE, kind: "From the transcript" }),
  "motion-plan": () => ({
    icon: ClipboardList,
    tint: CATEGORY_TINTS.video,
    kind: "AI plans the pieces",
  }),
  motion: (node) => ({
    icon: PanelsTopLeft,
    tint: CATEGORY_TINTS.video,
    kind: getPreset(node.input.style)?.name ?? "Your team's style",
  }),
  cleanup: (node) => ({
    icon: ScissorsLineDashed,
    tint: CATEGORY_TINTS.video,
    kind: said(CLEANUP_HOOKS, node.input.hooks, "Splits hook takes you name"),
  }),
  "footage-check": (node) => ({
    icon: ScanSearch,
    tint: CATEGORY_TINTS.video,
    kind: footageCheckSentence(node.input),
  }),
  subtitles: (node) => ({
    icon: Languages,
    tint: CATEGORY_TINTS.media,
    kind: subtitleLanguagesSentence(node.input),
  }),
  "sound-effects": (node) => ({
    icon: AudioLines,
    tint: CATEGORY_TINTS.video,
    kind: said(SOUND_LEVEL, node.input.level, "Your team's level"),
  }),
  if: (node) => ({ icon: Signpost, tint: LOGIC_TINT, kind: conditionSentence(node.input) }),
  wait: (node) => ({ icon: Clock, tint: LOGIC_TINT, kind: waitSentence(node.input) }),
  send: (node) => ({ icon: Send, tint: LOGIC_TINT, kind: sendSentence(node.input) }),
  agent: (node) => ({
    icon: Bot,
    tint: "text-teal-700 dark:text-teal-400",
    kind: agentLine(node.input),
  }),
  automation: (node) => ({
    icon: Workflow,
    tint: LOGIC_TINT,
    kind: waitsForRun(node) ? "Waits for it to finish" : "Starts it and carries on",
  }),
  "edit-style": (node) => ({ icon: Palette, tint: AMBER, kind: editStyleLine(node.input) }),
  export: () => ({
    icon: Clapperboard,
    tint: "text-indigo-600 dark:text-indigo-400",
    kind: "Premiere, Resolve, Final Cut",
  }),
};

/** The icon, colour and second line for a step, shared by the canvas and the small previews. */
export function nodeLook(node: LookedAt): Look {
  if (Object.hasOwn(KIND_LOOKS, node.kind)) return KIND_LOOKS[node.kind](node);
  const step = getStep(node.stepId ?? "");
  if (!step)
    return { icon: Shapes, tint: "text-muted-foreground", kind: "No longer in the catalog" };
  return {
    icon: STEP_ICONS[step.id] ?? CATEGORY_ICONS[step.category],
    tint: CATEGORY_TINTS[step.category],
    kind: CATEGORY_LABELS[step.category],
  };
}

/** A tool on an Agent step shows the icon and colour of the step it runs. */
export function toolLook(type: string) {
  if (!type.startsWith("step:")) return undefined;
  const look = nodeLook({ kind: "step", stepId: type.slice("step:".length), input: {} });
  return { icon: look.icon, tint: look.tint };
}
