import { STARTERS } from "@takewon/automation-core";

/** A video the speed test runs through ready-mades. Always the same file, so runs compare. */
export interface Clip {
  id: string;
  name: string;
  url: string;
  seconds: number;
  shape: "vertical" | "wide";
}

/** One run of the test: a ready-made on a video. */
export interface PlanItem {
  clip: Clip;
  readyMadeId: string;
  readyMadeName: string;
}

const CLIPS_AT = "https://pub-3d40216e6b8248f8ae21488b053c3285.r2.dev/speed-test/clips";

/**
 * The videos the test uses by default, all public domain (NASA), each like a kind of file
 * people upload. Every run uses the same files, so runs compare.
 * - 40 s vertical, 81 s wide, 8 min wide: one person talking to camera with questions off
 *   camera (interview with astronaut Jeanette Epps, October 2019), re-encoded at 30 fps.
 * - 60 s phone clip: one person, vertical 1080x1920 at 60 fps in HEVC at 12 Mbps, the
 *   file a phone saves; cut and cropped from the 4K conversation below.
 * - 3 min 4K: two people talking, a 4K 60 fps camera file as it was recorded
 *   (Launch Director fireside chat, April 2024).
 * - 14 min podcast: two people at a table with microphones, filmed with a wide shot and
 *   close-ups, with cutaways (Rocket Ranch podcast, February 2021), 1080p 60 fps.
 * - 30 min webinar: a Teams meeting recording, slides shared with a strip of faces, then
 *   a grid of speakers (Black History Month lunch and learn panel, February 2021).
 */
export const DEFAULT_CLIPS: Clip[] = [
  {
    id: "talking-head-40s-vertical",
    name: "40 s vertical talking head",
    url: `${CLIPS_AT}/talking-head-40s-vertical.mp4`,
    seconds: 40,
    shape: "vertical",
  },
  {
    id: "talking-head-81s-wide",
    name: "81 s wide talking head",
    url: `${CLIPS_AT}/talking-head-81s-wide.mp4`,
    seconds: 81,
    shape: "wide",
  },
  {
    id: "interview-8min-wide",
    name: "8 min wide interview",
    url: `${CLIPS_AT}/interview-8min-wide.mp4`,
    seconds: 480,
    shape: "wide",
  },
  {
    id: "phone-vertical-hevc60-60s",
    name: "60 s phone clip, vertical HEVC 60 fps",
    url: `${CLIPS_AT}/phone-vertical-hevc60-60s.mp4`,
    seconds: 60,
    shape: "vertical",
  },
  {
    id: "conversation-4k60-3min",
    name: "3 min 4K 60 fps conversation",
    url: `${CLIPS_AT}/conversation-4k60-3min.mp4`,
    seconds: 180,
    shape: "wide",
  },
  {
    id: "podcast-14min-wide",
    name: "14 min two-person studio podcast",
    url: `${CLIPS_AT}/podcast-14min-wide.mp4`,
    seconds: 856,
    shape: "wide",
  },
  {
    id: "webinar-30min-screen-share",
    name: "30 min webinar with shared slides",
    url: `${CLIPS_AT}/webinar-30min-screen-share.mp4`,
    seconds: 1800,
    shape: "wide",
  },
];

/**
 * Which ready-mades each video goes through. The main ones people switch on first, and
 * none that pays an AI model for every video, so a test run costs nothing but toolkit time.
 */
export const DEFAULT_PLAN: Record<string, string[]> = {
  "talking-head-40s-vertical": ["caption-uploads", "clean-up-recording", "social-clips"],
  "talking-head-81s-wide": [
    "caption-uploads",
    "vertical-blur-captions",
    "follow-speaker-vertical",
    "clean-up-recording",
    "social-clips",
  ],
  "interview-8min-wide": ["social-clips", "clips-follow-speaker", "clean-up-recording"],
  "phone-vertical-hevc60-60s": ["caption-uploads", "clean-up-recording", "ready-to-post"],
  "conversation-4k60-3min": [
    "caption-uploads",
    "follow-speaker-vertical",
    "clean-up-recording",
    "ready-to-post",
  ],
  "podcast-14min-wide": ["social-clips", "clips-follow-speaker", "clean-up-recording"],
  "webinar-30min-screen-share": ["social-clips", "clean-up-recording", "caption-uploads"],
};

export interface PlanOptions {
  clips?: Clip[];
  plan?: Record<string, string[]>;
  /** Only these videos, by id. */
  onlyClips?: string[];
  /** Only these ready-mades, by id. */
  onlyReadyMades?: string[];
}

/** The runs to make, one after another, shortest video first. */
export function planRuns(options: PlanOptions = {}): PlanItem[] {
  const clips = options.clips ?? DEFAULT_CLIPS;
  const plan = options.plan ?? DEFAULT_PLAN;
  for (const id of options.onlyClips ?? []) {
    if (!clips.some((clip) => clip.id === id)) {
      throw new Error(`There is no video "${id}". Videos: ${clips.map((c) => c.id).join(", ")}.`);
    }
  }
  const items: PlanItem[] = [];
  for (const clip of [...clips].sort((a, b) => a.seconds - b.seconds)) {
    if (options.onlyClips?.length && !options.onlyClips.includes(clip.id)) continue;
    for (const readyMadeId of plan[clip.id] ?? []) {
      if (options.onlyReadyMades?.length && !options.onlyReadyMades.includes(readyMadeId)) {
        continue;
      }
      const starter = STARTERS.find((candidate) => candidate.id === readyMadeId);
      if (!starter) throw new Error(`There is no ready-made "${readyMadeId}".`);
      items.push({ clip, readyMadeId, readyMadeName: starter.name });
    }
  }
  return items;
}

/**
 * How long one run may take before the test stops it and calls it too slow: a quarter of
 * an hour, plus eight times the video's length.
 */
export function timeLimitMs(clip: Clip): number {
  return (15 * 60 + clip.seconds * 8) * 1000;
}

/** The name of the automation the test keeps for a ready-made on its team. */
export function automationName(readyMadeName: string): string {
  return `Speed Test: ${readyMadeName}`;
}
