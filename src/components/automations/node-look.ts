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

/** The icon, colour and second line for a step, shared by the canvas and the small previews. */
export function nodeLook(node: Pick<AutomationNode, "kind" | "stepId" | "input">): {
  icon: LucideIcon;
  tint: string;
  kind: string;
} {
  if (node.kind === "approval") {
    return {
      icon: UserCheck,
      tint: "text-amber-600 dark:text-amber-400",
      kind: approvalShort(node.input),
    };
  }
  if (node.kind === "clips") {
    return {
      icon: Scissors,
      tint: "text-orange-600 dark:text-orange-400",
      kind: String(node.input.platform ?? "No platform picked"),
    };
  }
  if (node.kind === "moments") {
    const count = Number(node.input.count) || 5;
    return {
      icon: Star,
      tint: "text-orange-600 dark:text-orange-400",
      kind: node.input.platform
        ? `${count} for ${String(node.input.platform)}`
        : "No platform picked",
    };
  }
  if (node.kind === "broll") {
    const often = { light: "Now and then", busy: "Often" }[String(node.input.often)] ?? "Regularly";
    const from =
      node.input.sources === "library"
        ? "your library"
        : node.input.sources === "stock"
          ? "free stock"
          : "library and stock";
    return {
      icon: PictureInPicture2,
      tint: "text-orange-600 dark:text-orange-400",
      kind: `${often}, from ${from}`,
    };
  }
  if (node.kind === "broll-plan") {
    return {
      icon: Bot,
      tint: "text-orange-600 dark:text-orange-400",
      kind: "AI picks the moments",
    };
  }
  if (node.kind === "carousel") {
    const layout = CAROUSEL_LAYOUTS.find(
      (one) => one.id === carouselNodeSettings(node.input).layout,
    );
    return {
      icon: GalleryHorizontal,
      tint: "text-orange-600 dark:text-orange-400",
      kind: `AI writes it, ${layout?.title ?? "Headline"}`,
    };
  }
  if (node.kind === "chapters") {
    return {
      icon: ListOrdered,
      tint: "text-orange-600 dark:text-orange-400",
      kind: "From the transcript",
    };
  }
  if (node.kind === "motion-plan") {
    return {
      icon: ClipboardList,
      tint: CATEGORY_TINTS.video,
      kind: "AI plans the pieces",
    };
  }
  if (node.kind === "motion") {
    const preset = getPreset(node.input.style);
    return {
      icon: PanelsTopLeft,
      tint: CATEGORY_TINTS.video,
      kind: preset ? preset.name : "Your team's style",
    };
  }
  if (node.kind === "cleanup") {
    const hooks = node.input.hooks;
    return {
      icon: ScissorsLineDashed,
      tint: CATEGORY_TINTS.video,
      kind:
        hooks === "none"
          ? "One cleaned video"
          : hooks === "count"
            ? "First takes are hooks"
            : "Splits hook takes you name",
    };
  }
  if (node.kind === "footage-check") {
    return {
      icon: ScanSearch,
      tint: CATEGORY_TINTS.video,
      kind: footageCheckSentence(node.input),
    };
  }
  if (node.kind === "subtitles") {
    return {
      icon: Languages,
      tint: CATEGORY_TINTS.media,
      kind: subtitleLanguagesSentence(node.input),
    };
  }
  if (node.kind === "sound-effects") {
    const level = node.input.level;
    return {
      icon: AudioLines,
      tint: CATEGORY_TINTS.video,
      kind:
        level === "heavy" ? "On every number" : level === "light" ? "A few" : "Your team's level",
    };
  }
  if (node.kind === "if") {
    return { icon: Signpost, tint: LOGIC_TINT, kind: conditionSentence(node.input) };
  }
  if (node.kind === "wait") {
    return { icon: Clock, tint: LOGIC_TINT, kind: waitSentence(node.input) };
  }
  if (node.kind === "send") {
    return { icon: Send, tint: LOGIC_TINT, kind: sendSentence(node.input) };
  }
  if (node.kind === "agent") {
    return { icon: Bot, tint: "text-teal-700 dark:text-teal-400", kind: agentLine(node.input) };
  }
  if (node.kind === "automation") {
    return {
      icon: Workflow,
      tint: LOGIC_TINT,
      kind: waitsForRun(node) ? "Waits for it to finish" : "Starts it and carries on",
    };
  }
  if (node.kind === "edit-style") {
    return {
      icon: Palette,
      tint: "text-amber-600 dark:text-amber-400",
      kind: editStyleLine(node.input),
    };
  }
  if (node.kind === "export") {
    return {
      icon: Clapperboard,
      tint: "text-indigo-600 dark:text-indigo-400",
      kind: "Premiere, Resolve, Final Cut",
    };
  }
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
