// What the "pick" stage asks the agent server's model about one video, by the kind of step
// (Best Moments, Chapters, Plan B-Roll, Plan Motion Graphics, Carousel).
import {
  type AutomationEdge,
  type AutomationNode,
  BROLL_GAPS,
  brollSettings,
  carouselAsk,
  carouselNodeSettings,
  chapterSettings,
  MAX_CUTAWAYS,
  type MotionSetup,
  momentSettings,
  motionPlanSettings,
  nearestUpstreamOfKind,
  type SoundLevel,
  transcriptText,
  type Word,
} from "@takewon/automation-core";

export const PICK_KINDS = ["moments", "chapters", "broll-plan", "motion-plan", "carousel"] as const;
export type PickKind = (typeof PICK_KINDS)[number];

export const isPickKind = (kind: string): kind is PickKind =>
  (PICK_KINDS as readonly string[]).includes(kind);

/** What a pick knows about its step, as `loadPick` gives it. */
export type PickStep = {
  kind: PickKind;
  input: Record<string, unknown>;
  carriedOutBy: Record<string, unknown>;
  motion: { setup: MotionSetup; level: SoundLevel } | null;
  title: string;
  houseRules: string;
  model: string | null;
  brief: string;
};

/** What Plan B-Roll asks for, from its own settings and those of the Add B-Roll after it. */
function brollPlanSettings(
  input: Record<string, unknown>,
  carriedOutBy: Record<string, unknown>,
  duration: number,
) {
  const add = brollSettings(carriedOutBy);
  const gap = BROLL_GAPS[add.often];
  return {
    count: Math.max(1, Math.min(MAX_CUTAWAYS, Math.ceil(duration / (gap + add.seconds)))),
    gap,
    skipOpening: add.skipOpening,
    lookFor: typeof input.lookFor === "string" ? input.lookFor.trim().slice(0, 1000) : "",
  };
}

type Moments = ReturnType<typeof momentSettings>;

/** The Best Moments settings the model reads. */
function momentsAsk({ count, minSeconds, maxSeconds, platform, topics, lookFor }: Moments) {
  return { count, minSeconds, maxSeconds, platform, topics, lookFor };
}

/** The step's settings, as the model reads them for a video this long. */
function pickSettings(step: PickStep, duration: number) {
  switch (step.kind) {
    case "broll-plan":
      return brollPlanSettings(step.input, step.carriedOutBy, duration);
    case "motion-plan":
      return step.motion
        ? motionPlanSettings(step.motion.setup, duration, step.input, step.motion.level)
        : chapterSettings(step.input);
    case "carousel":
      return carouselAsk(carouselNodeSettings(step.input));
    case "moments":
      return momentsAsk(momentSettings(step.input));
    default:
      return chapterSettings(step.input);
  }
}

const ASKED_KIND = { "broll-plan": "broll", "motion-plan": "motion" } as const;

/** The question about one video: its transcript, the step's settings and the team's rules. */
export function pickQuestion(
  step: PickStep,
  video: { duration: number; avoid: { start: number; end: number }[] },
  words: Word[],
) {
  const duration = video.duration || words[words.length - 1].end;
  const kind =
    step.kind === "broll-plan" || step.kind === "motion-plan" ? ASKED_KIND[step.kind] : step.kind;
  return {
    kind,
    title: step.title.slice(0, 300),
    duration,
    transcript: transcriptText(words),
    settings: pickSettings(step, duration),
    ...(step.kind === "moments" ? { avoid: video.avoid } : {}),
    houseRules: step.houseRules.slice(0, 2000),
    // Only when the team picked one, so saved answers made on the default still match.
    ...(step.model ? { model: step.model } : {}),
    ...(step.brief ? { brief: step.brief } : {}),
  };
}

/** For Plan B-Roll: the settings of the Add B-Roll step that will carry the plan out. */
export function carriedOutByOf(
  node: AutomationNode,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
): Record<string, unknown> {
  if (node.kind !== "broll-plan") return {};
  const broll = nodes.find(
    (other) =>
      other.kind === "broll" &&
      nearestUpstreamOfKind(other.id, "broll-plan", nodes, edges)?.id === node.id,
  );
  return broll?.input ?? {};
}
