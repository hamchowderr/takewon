import { Agent } from "@mastra/core/agent";
import { z } from "zod";
import { env } from "../../lib/env";
import { onTeamKey, TEAM_KEY } from "./team-key";

/**
 * Picking the best moments of a recording, and grouping one into chapters, for the
 * dashboard's Best Moments and Chapters steps (convex/library/moments.ts there). The model only
 * reads the transcript and quotes what it picks; the dashboard finds each quote in the
 * transcript word for word and sets the clip's edges from the words' own timestamps, so
 * nothing here decides where a cut lands.
 */

const MAX_TRANSCRIPT = 200_000;

const momentSettings = z.object({
  count: z.number().int().min(1).max(20),
  minSeconds: z.number().min(0).max(1000),
  maxSeconds: z.number().min(1).max(1000),
  platform: z.string().max(100),
  topics: z.string().max(500).default(""),
  lookFor: z.string().max(1000).default(""),
});

const chapterSettings = z.object({
  count: z.number().int().min(0).max(30),
  bullets: z.number().int().min(0).max(6),
});

const brollSettings = z.object({
  /** At most this many cutaways. */
  count: z.number().int().min(1).max(40),
  /** Seconds kept on the speaker between two cutaways. */
  gap: z.number().min(0).max(120),
  /** Seconds at the start with no cutaway. */
  skipOpening: z.number().min(0).max(600),
  lookFor: z.string().max(1000).default(""),
});

const motionSettings = z.object({
  /** At most this many beats. */
  count: z.number().int().min(1).max(40),
  /** Seconds kept between two beats. */
  gap: z.number().min(0).max(120),
  pieces: z.array(z.enum(["keyword", "stat", "quote", "chapter", "transition"])).max(5),
  /** Whether a keyword may say what is not said word for word. */
  showsUnsaid: z.boolean(),
  /** Whether each beat picks its sound. */
  sounds: z.boolean(),
  look: z.string().max(30).default(""),
  notes: z.string().max(2000).default(""),
  lookFor: z.string().max(1000).default(""),
});

const carouselSettings = z.object({
  /** Slides to write: the hook and the ones after it, not the call to action. */
  slides: z.number().int().min(2).max(19),
  lookFor: z.string().max(1000).default(""),
});

const MOTION_SOUNDS = "whoosh, pop, impact, ding, tick, slide, thud, click, riser";

const span = z.object({ start: z.number().finite(), end: z.number().finite() });

export const momentsRequest = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("moments"),
    title: z.string().max(300).default(""),
    duration: z.number().finite().nonnegative(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT),
    settings: momentSettings,
    avoid: z.array(span).max(500).default([]),
    houseRules: z.string().max(2000).default(""),
    model: z.string().max(100).optional(),
    brief: z.string().max(2000).default(""),
  }),
  z.object({
    kind: z.literal("chapters"),
    title: z.string().max(300).default(""),
    duration: z.number().finite().nonnegative(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT),
    settings: chapterSettings,
    houseRules: z.string().max(2000).default(""),
    model: z.string().max(100).optional(),
    brief: z.string().max(2000).default(""),
  }),
  z.object({
    kind: z.literal("motion"),
    title: z.string().max(300).default(""),
    duration: z.number().finite().nonnegative(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT),
    settings: motionSettings,
    houseRules: z.string().max(2000).default(""),
    model: z.string().max(100).optional(),
    brief: z.string().max(2000).default(""),
  }),
  z.object({
    kind: z.literal("carousel"),
    title: z.string().max(300).default(""),
    duration: z.number().finite().nonnegative(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT),
    settings: carouselSettings,
    houseRules: z.string().max(2000).default(""),
    model: z.string().max(100).optional(),
    brief: z.string().max(2000).default(""),
  }),
  z.object({
    kind: z.literal("broll"),
    title: z.string().max(300).default(""),
    duration: z.number().finite().nonnegative(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT),
    settings: brollSettings,
    houseRules: z.string().max(2000).default(""),
    model: z.string().max(100).optional(),
    brief: z.string().max(2000).default(""),
  }),
]);

export type MomentsRequest = z.infer<typeof momentsRequest>;

export const MOMENTS_INSTRUCTIONS = `You read the transcript of a team's recording and pick from it, for a video dashboard. You never edit video: the dashboard cuts what you pick.

The transcript has one sentence a line, each with the time it starts, like "[1:05] And that is when it clicked.". Times are minutes:seconds.

Your answer is read by a program, so:
- Answer with one JSON object and nothing else: no words before or after it, no code fence.
- Every quote you give is copied exactly from the transcript, word for word, as one unbroken stretch: the same words in the same order, nothing added, left out, reworded or corrected. Leave out the [times]. A quote that is not in the transcript exactly is thrown away.`;

/**
 * How hard the model thinks when it picks. At medium, Claude Sonnet 5.5 skipped thinking
 * on a 64-minute recording: clips came out short, titles went missing, and it wrote an
 * answer, then "Correction:" and a second one. At high it thought for about 2,000 tokens
 * and every clip fit (checked 2026-11-26 on a real recording).
 */
export const MOMENTS_EFFORT = "high" as const;

export const momentsAgent = new Agent({
  id: "moments",
  name: "Best Moments",
  description:
    "Picks the best moments of a transcript, groups it into chapters, or plans its B-Roll.",
  instructions: MOMENTS_INSTRUCTIONS,
  // On the team's own Anthropic key when the dashboard sent the team and it has one.
  model: ({ requestContext }) => {
    const key = requestContext.get(TEAM_KEY);
    const picked = requestContext.get(PICK_MODEL);
    return onTeamKey(
      typeof picked === "string" ? picked : env.CHAT_MODEL,
      typeof key === "string" ? key : null,
    );
  },
  defaultOptions: {
    providerOptions: {
      anthropic: { thinking: { type: "adaptive" }, effort: MOMENTS_EFFORT },
    },
  },
});

/**
 * The model a pick runs on: the team's pick from Settings > Agent when it is a Claude
 * model the server allows, else the server's own. Picks lean on Claude's adaptive
 * thinking and its batch service, so a team on another provider's model picks on Claude.
 */
export function pickModel(teamModel: string | undefined, allowed: ReadonlySet<string>): string {
  return teamModel && teamModel.startsWith("anthropic/") && allowed.has(teamModel)
    ? teamModel
    : env.CHAT_MODEL;
}

/** Request context key for the model one pick runs on. */
export const PICK_MODEL = "pickModel";

/** "1:05" or "1:02:03". */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * The request as the model reads it, in two parts. The recording and its transcript come
 * first and are the same for every question about that recording (moments with other
 * settings, chapters, B-Roll, motion), so they are cached and a re-run reads them at a
 * tenth of the price. What this question asks comes after, where the model reads it last.
 */
export function momentsParts(request: MomentsRequest): { recording: string; ask: string } {
  const about = request.title ? `"${request.title}", ` : "";
  const recording = [
    `The recording: ${about}${clockTime(request.duration)} long.`,
    "",
    "The transcript:",
    request.transcript,
  ].join("\n");
  return { recording, ask: momentsAsk(request) };
}

/**
 * The request as the agent's user message: the recording and transcript first, behind a
 * cache breakpoint, then the question.
 */
export function momentsMessage(request: MomentsRequest) {
  const { recording, ask } = momentsParts(request);
  return {
    role: "user" as const,
    content: [
      {
        type: "text" as const,
        text: recording,
        providerOptions: { anthropic: { cacheControl: { type: "ephemeral" as const } } },
      },
      { type: "text" as const, text: ask },
    ],
  };
}

/** The request as one message for the model, recording first. */
export function momentsPrompt(request: MomentsRequest): string {
  const { recording, ask } = momentsParts(request);
  return `${recording}\n\n${ask}`;
}

/** One kind of question the agent is asked about a recording. */
type Ask<K extends MomentsRequest["kind"]> = Extract<MomentsRequest, { kind: K }>;

/** Picking moments to post as clips, and how to rate them. */
function momentsLines(request: Ask<"moments">): string[] {
  const s = request.settings;
  const lines: string[] = [];
  // A few more than asked for, best first, so a pick that cannot be used still leaves enough.
  const ask = Math.min(s.count + 3, 25);
  lines.push(
    "",
    `Pick up to ${ask} moments to post as clips on ${s.platform || "social media"}, best first. The team will use the best ${s.count}.`,
    `Each moment runs ${s.minSeconds} to ${s.maxSeconds} seconds: judge it from the times of the lines it covers. Moments never overlap.`,
    "A good moment stands on its own for someone who has not seen the rest: it opens with a line that makes people stay, makes one clear point or tells one story, and ends when that point lands, not in the middle of a thought.",
  );
  if (s.topics.trim()) lines.push(`Favour these subjects: ${s.topics.trim()}`);
  if (s.lookFor.trim()) lines.push(`What makes a good moment for this team: ${s.lookFor.trim()}`);
  if (request.avoid.length > 0) {
    lines.push(
      `These parts can't be used (already made into clips, or on slides too crowded to read on a phone), so pick nothing that overlaps them: ${request.avoid
        .map((part) => `${clockTime(part.start)} to ${clockTime(part.end)}`)
        .join(", ")}.`,
    );
  }
  lines.push(
    "",
    "",
    `Rate each moment from 1 to 10 on four things, as a short-video editor would before posting it on ${s.platform || "social media"}:`,
    "- hook: do its first seconds make someone stop scrolling, and do they say what the clip is about?",
    "- flow: does it make one point or tell one story from start to finish, and end where it lands?",
    "- value: does it teach, move or entertain someone who has seen nothing else of the recording?",
    `- fit: does it suit ${s.platform || "the platform"}${s.topics.trim() || s.lookFor.trim() ? " and what the team asked for above" : ""}?`,
    "Be strict and use the whole range: most moments are a 5 to 7, and a 9 or 10 is rare. Rate each moment on its own, not against the others. List the moments best first by these ratings.",
    "",
    'Answer as {"moments":[{"start":"…","end":"…","title":"…","why":"…","score":{"hook":7,"flow":8,"value":6,"fit":7}}]}: start is the moment\'s first 5 to 12 words and end is its last 5 to 12 words, each copied exactly from the transcript; the clip runs from the first word of start to the last word of end, so pick end where the moment really finishes, not after its first sentence. title is a short title for the clip, at most 8 words; why is one sentence on why it works.',
  );
  return lines;
}

/** Planning motion graphics beats. */
function motionLines(request: Ask<"motion">): string[] {
  const s = request.settings;
  const lines: string[] = [];
  const pieces: Record<string, string> = {
    keyword:
      "keyword: one word or a short phrase slams onto the screen as it is said (text is the word or phrase, at most 4 words)",
    stat: 'stat: a number that is said, shown big with what it counts (text is the figure as written, such as "40%" or "$12,000"; subtitle is what it counts, at most 5 words)',
    quote:
      "quote: a line worth repeating shown as a quote card (quote is the whole line; text is left empty)",
    chapter:
      "chapter: a band with a short name for the part that starts here (text is the name, at most 5 words)",
    transition:
      "transition: a quick wipe where the talk moves on to something new (text is left empty)",
  };
  lines.push(
    "",
    `Plan motion graphics for this video: up to ${s.count} beats, each a designed piece drawn over the video as the words are said. The opening title, the speaker's name and the ending are added for you; plan only what goes between them.`,
    "Pieces you can use:",
    ...s.pieces.map((piece) => `- ${pieces[piece]}`),
    `Keep at least ${s.gap} seconds between two beats, and leave stretches clear: fewer, stronger beats beat many weak ones. Put beats where they help someone watching with the sound off follow the point, and never on filler.`,
    s.showsUnsaid
      ? "A keyword may sum up the point in your own words."
      : "A keyword uses only words said in its quote.",
  );
  if (s.look) lines.push(`The look is ${s.look}.`);
  if (s.sounds) {
    lines.push(
      `Give each beat the sound it comes in with, from: ${MOTION_SOUNDS}, or "none". Leave sound empty for the piece's usual sound. Use few loud ones (impact, riser).`,
    );
  }
  if (s.notes.trim()) lines.push("The team's style notes:", s.notes.trim());
  if (s.lookFor.trim()) lines.push(`What the graphics should bring out: ${s.lookFor.trim()}`);
  lines.push(
    "",
    'For each beat, quote the words said just as it should come in (3 to 12 words; for a quote card, the whole line). Answer as {"beats":[{"quote":"…","piece":"…","text":"…","subtitle":"…","sound":"…"}]}, in the order they are said.',
  );
  return lines;
}

/** Writing a carousel from what is said. */
function carouselLines(request: Ask<"carousel">): string[] {
  const s = request.settings;
  const lines: string[] = [];
  lines.push(
    "",
    `Write a carousel from this recording: ${s.slides} slides to swipe through on Instagram or LinkedIn, made only from what is said in it. The call to action at the end is added for you; do not write one.`,
    "The first slide is the hook: a short headline (at most 10 words) that makes someone stop scrolling and promises what the slides give. Then one idea a slide, in an order that builds, each one clear to someone who has not seen the recording.",
    'Each slide after the hook is one of: "point" (a title of at most 10 words and a body of one or two short sentences), "list" (a title and 3 to 5 short items), "quote" (a line worth repeating, said word for word: its title is that line), or "number" (a figure that is said, such as "73%", of at most 12 characters, with a title saying what it counts; a longer figure such as a price range goes on a point). Use few quotes and numbers, and only where the recording has them.',
    "Write titles and bodies in plain words, in the speaker's own voice where you can; never add facts, names or numbers that are not said.",
    'For every slide, "said" is the words said that it was made from (5 to 30 words), copied exactly from the transcript. A slide whose "said" is not in the transcript word for word is thrown away, and so is a quote whose title is not inside its "said", or a number whose figure is not.',
  );
  if (s.lookFor.trim()) lines.push(`What the carousel should be about: ${s.lookFor.trim()}`);
  lines.push(
    "",
    'Answer as {"hook":{"title":"…","body":"…","said":"…"},"slides":[{"kind":"point","title":"…","body":"…","items":["…"],"number":"…","said":"…"}]}, with the slides in the order they are swiped. Leave out the fields a kind does not use; body on the hook is optional.',
  );
  return lines;
}

/** Planning B-Roll cutaways. */
function brollLines(request: Ask<"broll">): string[] {
  const s = request.settings;
  const lines: string[] = [];
  lines.push(
    "",
    `Plan B-Roll for this talking-head video: up to ${s.count} short cutaways, each a few seconds of footage shown while the speaker keeps talking.`,
    "Pick the moments where showing something helps: a place, an object, an action or an idea that can be filmed or found as stock footage. Skip moments that are about feelings or opinions with nothing to show, and keep the strongest lines of the speaker on their face.",
    `No cutaway in the first ${s.skipOpening} seconds. Keep at least ${s.gap} seconds between cutaways.`,
    'For each one, quote the words said just as the cutaway should start (3 to 10 words) and say in a few plain words what the footage should show, as you would search a stock site: "a cluttered home garage", not "his early days".',
  );
  if (s.lookFor.trim()) lines.push(`What the cutaways should favour: ${s.lookFor.trim()}`);
  lines.push("", 'Answer as {"cutaways":[{"quote":"…","show":"…"}]}, in the order they are said.');
  return lines;
}

/** Grouping the recording into chapters. */
function chapterLines(request: Ask<"chapters">): string[] {
  const s = request.settings;
  const lines: string[] = [];
  lines.push(
    "",
    s.count > 0
      ? `Group the recording into at most ${s.count} chapters by topic, in order.`
      : "Group the recording into chapters by topic, in order: as many as its topics need, usually one every few minutes, and none shorter than 10 seconds.",
    "The first chapter starts at the beginning.",
    s.bullets > 0
      ? `For each chapter give a short title (at most 6 words), its opening (the first 6 to 12 words of the chapter, copied exactly from the transcript) and ${s.bullets} short bullets of show notes saying what is covered.`
      : "For each chapter give a short title (at most 6 words) and its opening (the first 6 to 12 words of the chapter, copied exactly from the transcript).",
    "",
    'Answer as {"chapters":[{"title":"…","opening":"…","bullets":["…"]}]}.',
  );
  return lines;
}

/** The team's house rules and this video's brief, when they have them. */
function teamLines(request: MomentsRequest): string[] {
  const lines: string[] = [];
  if (request.houseRules.trim()) {
    lines.push("The team's house rules:", request.houseRules.trim(), "");
  }
  if (request.brief.trim()) {
    lines.push(
      "",
      "The brief for this video (pacing and direction from the team; follow it where it applies):",
      request.brief.trim(),
    );
  }
  return lines;
}

/** The question for each kind of request. */
function kindLines(request: MomentsRequest): string[] {
  switch (request.kind) {
    case "moments":
      return momentsLines(request);
    case "motion":
      return motionLines(request);
    case "carousel":
      return carouselLines(request);
    case "broll":
      return brollLines(request);
    case "chapters":
      return chapterLines(request);
  }
}

/** What this question asks, without the transcript. */
function momentsAsk(request: MomentsRequest): string {
  return [...teamLines(request), ...kindLines(request)].join("\n").trim();
}

/** What one answer used, in the names the dashboard reads (convex/library/moments.ts there). */
export interface DashboardUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * The AI SDK's usage for one answer, as the dashboard reads it. Newer AI SDK versions
 * count cached input inside inputTokens and split it in inputTokenDetails; older ones
 * count only uncached input there and put cache reads in cachedInputTokens.
 */
export function dashboardUsage(usage: unknown, providerMetadata?: unknown): DashboardUsage {
  const u = (usage ?? {}) as Record<string, unknown>;
  const details = (u.inputTokenDetails ?? {}) as Record<string, unknown>;
  const anthropic = ((providerMetadata ?? {}) as Record<string, unknown>).anthropic as
    Record<string, unknown> | undefined;
  const n = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);
  const cacheRead = n(details.cacheReadTokens ?? u.cachedInputTokens);
  const cacheWrite = n(details.cacheWriteTokens ?? anthropic?.cacheCreationInputTokens);
  const uncached =
    typeof details.noCacheTokens === "number"
      ? n(details.noCacheTokens)
      : typeof details.cacheReadTokens === "number"
        ? Math.max(0, n(u.inputTokens) - cacheRead - cacheWrite)
        : n(u.inputTokens);
  return {
    inputTokens: uncached,
    outputTokens: n(u.outputTokens),
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  };
}
