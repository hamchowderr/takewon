/**
 * The Add Motion Graphics and Add Sound Effects steps in a run. Both start like Best
 * moments: each video is transcribed with word timestamps ("listen", lib/moments.ts).
 * Then its words are read into the dashboard ("place", convex/library/motion.ts), the pieces and
 * sounds are placed by plain rules, and one render per video is sent ("render"). No AI.
 */
export const isMotionKind = (kind: string) => kind === "motion" || kind === "sound-effects";

/** Steps that transcribe, read the words into the dashboard ("place"), then render. */
export const isPlaceKind = (kind: string) => isMotionKind(kind) || kind === "cleanup";
