import type { CleanupPart } from "./cleanup";

const round3 = (value: number) => Math.round(value * 1000) / 1000;

// The request -------------------------------------------------------------------------

type Option = { option: string; argument?: string | number };
const opt = (option: string, argument?: string | number): Option =>
  argument === undefined ? { option } : { option, argument };

/** A frame rate the sound can be cut on exactly: whole, and a part of 48000. */
export function cutRate(fps: number | undefined): number {
  const whole = Math.round(fps && fps > 0 ? fps : 30);
  for (const rate of [whole, 30, 25, 24]) {
    if (rate >= 10 && rate <= 60 && 48000 % rate === 0) return rate;
  }
  return 30;
}

/** One kept stretch of a part, as frame numbers counted from where the part is read. */
export interface KeptFrames {
  /** Where the part is read from in the recording, in seconds. */
  from: number;
  /** Where it stops being read, in seconds. */
  to: number;
  rate: number;
  /** The kept stretches, first and last frame, in order. */
  frames: [number, number][];
}

/** A part's kept stretches as whole frames at the rate it is cut on. */
export function keptFrames(part: Pick<CleanupPart, "keep">, fps: number | undefined): KeptFrames {
  const rate = cutRate(fps);
  const from = Math.max(0, part.keep[0]?.start ?? 0);
  const to = part.keep[part.keep.length - 1]?.end ?? from;
  const frames: [number, number][] = [];
  for (const range of part.keep) {
    const first = Math.round((range.start - from) * rate);
    const last = Math.round((range.end - from) * rate) - 1;
    if (last < first) continue;
    const previous = frames[frames.length - 1];
    if (previous && first <= previous[1] + 1) previous[1] = Math.max(previous[1], last);
    else frames.push([first, last]);
  }
  if (frames.length === 0) frames.push([0, 0]);
  return { from, to, rate, frames };
}

/**
 * How many frames each join's sound leads its picture by: the J-cut asked for, but never
 * so much that a stretch's picture would be left with fewer than half its frames. The
 * first stretch has no join before it, so its lead is always 0.
 */
export function jcutLeads(frames: [number, number][], jcut: number): number[] {
  return frames.map(([first, last], index) => {
    if (index === 0 || jcut <= 0) return 0;
    const before = frames[index - 1];
    const shortest = Math.min(last - first + 1, before[1] - before[0] + 1);
    return Math.max(0, Math.min(jcut, Math.floor(shortest / 2)));
  });
}

/**
 * The compose request for one part: the recording read from the part's first kept moment,
 * and only the kept frames passed on, picture and sound cut on the very same frames (the
 * sound by sample number, exactly 48000/rate samples a frame), so they never drift apart.
 * With `jcut` frames, each join's picture is cut that much later than its sound: the
 * stretch before shows a few more frames while the next line is already heard.
 */
export function cleanupRequest(
  url: string,
  part: Pick<CleanupPart, "keep">,
  fps: number | undefined,
  jcut = 0,
): Record<string, unknown> {
  const { from, to, rate, frames } = keptFrames(part, fps);
  const leads = jcutLeads(frames, jcut);
  const samples = 48000 / rate;
  const count = frames.length;
  const names = (prefix: string) => frames.map((_, index) => `[${prefix}${index}]`).join("");
  // Each kept stretch is trimmed by frame number from the picture and by the matching
  // sample number from the sound (one frame is exactly 48000/rate samples). A J-cut moves
  // the picture's cut at a join later by the lead on both sides of it, so every stretch's
  // picture and sound still run the same length and line up again right after the join.
  const video = frames.map(([first, last], index) => {
    const start = first + leads[index];
    const end = last + (index + 1 < count ? leads[index + 1] : 0);
    return `[pv${index}]trim=start_frame=${start}:end_frame=${end + 1},setpts=PTS-STARTPTS[cv${index}]`;
  });
  const audio = frames.map(
    ([first, last], index) =>
      `[pa${index}]atrim=start_sample=${first * samples}:end_sample=${(last + 1) * samples},asetpts=PTS-STARTPTS[ca${index}]`,
  );
  // Picture and sound are joined separately: one concat of both would pad each stretch's
  // shorter one to the longer, which undoes a J-cut.
  const lead = Math.max(0, ...leads);
  return {
    inputs: [
      {
        file_url: url,
        options: [
          ...(from > 0 ? [opt("-ss", round3(from))] : []),
          opt("-t", round3(to - from + 0.5 + lead / rate)),
        ],
      },
    ],
    filters: [
      {
        filter: `[0:v]setpts=PTS-STARTPTS,fps=${rate},format=yuv420p,split=${count}${names("pv")}`,
      },
      {
        filter: `[0:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,asplit=${count}${names("pa")}`,
      },
      ...video.map((filter) => ({ filter })),
      ...audio.map((filter) => ({ filter })),
      { filter: `${names("cv")}concat=n=${count}:v=1:a=0[v]` },
      { filter: `${names("ca")}concat=n=${count}:v=0:a=1[a]` },
    ],
    outputs: [
      {
        options: [
          opt("-map", "[v]"),
          opt("-map", "[a]"),
          opt("-c:v", "libx264"),
          opt("-preset", "veryfast"),
          opt("-crf", 20),
          opt("-r", rate),
          opt("-c:a", "aac"),
          opt("-b:a", "192k"),
          opt("-movflags", "+faststart"),
          opt("-f", "mp4"),
        ],
      },
    ],
  };
}

/**
 * The lip-sync check for one cleaned file: the stretches of the recording it kept, in the
 * recording's seconds and on the same frames it was cut on, so the toolkit can check each
 * join against the recording (/v1/video/sync/check).
 */
export function syncCheckRequest(
  file: string,
  source: string,
  part: Pick<CleanupPart, "keep">,
  fps: number | undefined,
  jcut = 0,
): Record<string, unknown> {
  const { from, rate, frames } = keptFrames(part, fps);
  const leads = jcutLeads(frames, jcut);
  let at = 0;
  const segments = frames.map(([first, last]) => {
    const segment = {
      start: round3(from + first / rate),
      end: round3(from + (last + 1) / rate),
      output: round3(at / rate),
    };
    at += last - first + 1;
    return segment;
  });
  return {
    video_url: file,
    source_url: source,
    segments,
    rate,
    ...(Math.max(0, ...leads) > 0 ? { lead_frames: Math.max(...leads) } : {}),
  };
}

/** What the toolkit's lip-sync check said about one cleaned file, kept with the step. */
export interface SyncResult {
  /** True when every join it could check was in sync, false when any was not, null when none could be checked. */
  inSync: boolean | null;
  checked: number;
  /** The joins found off, each with where it is in the cleaned file and how late the voice is. */
  off: { at: number; lateMs: number }[];
  /** How far the voice was from the lips at the worst join, in ms (below 0: ahead of them). */
  worstMs: number | null;
}

/** The toolkit's /v1/video/sync/check answer, read into what the step keeps. Null when it isn't one. */
export function readSyncCheck(result: unknown): SyncResult | null {
  const answer = (result as { response?: unknown } | null)?.response ?? result;
  if (!answer || typeof answer !== "object") return null;
  const { joins, checked, worst_ms: worst, in_sync: inSync } = answer as Record<string, unknown>;
  if (!Array.isArray(joins) || typeof checked !== "number") return null;
  const off = joins
    .filter(
      (join): join is { at: number; voice_late_ms: number } =>
        Boolean(join) &&
        (join as { checked?: unknown }).checked === true &&
        (join as { in_sync?: unknown }).in_sync === false &&
        typeof (join as { at?: unknown }).at === "number" &&
        typeof (join as { voice_late_ms?: unknown }).voice_late_ms === "number",
    )
    .map((join) => ({ at: join.at, lateMs: join.voice_late_ms }));
  return {
    inSync: typeof inSync === "boolean" ? inSync : null,
    checked,
    off,
    worstMs: typeof worst === "number" ? worst : null,
  };
}

/** "Lip sync checked at 12 joins: all in sync." / "Voice 167 ms behind the lips at 0:42." */
export function syncSentence(sync: SyncResult): string {
  const clock = (seconds: number) => {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  };
  if (sync.inSync === null || sync.checked === 0) {
    return "Lip sync could not be checked: the picture was too still or had no sound to match.";
  }
  if (sync.off.length === 0) {
    return `Lip sync checked at ${sync.checked} ${sync.checked === 1 ? "join" : "joins"}: all in sync.`;
  }
  return sync.off
    .map(
      (join) =>
        `Voice ${Math.abs(join.lateMs)} ms ${join.lateMs >= 0 ? "behind" : "ahead of"} the lips at ${clock(join.at)}.`,
    )
    .join(" ");
}

/**
 * The creator a file dropped in a watched folder belongs to: the folder it sits in, one
 * level inside the watched one ("raw-takes/Jane Doe/take 3.mp4" is Jane Doe's). Null for
 * a file straight in the watched folder.
 */
export function creatorFromKey(key: unknown, prefix: string): string | null {
  if (typeof key !== "string") return null;
  const at = key.indexOf(prefix);
  const rest = at < 0 ? null : key.slice(at + prefix.length);
  const parts = (rest ?? "").split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const name = parts[parts.length - 2].trim();
  return name && !/^\.+$/.test(name) ? name.slice(0, 80) : null;
}

/** Whether a file code is one of a cleaned recording's takes: "hook01".."hook09" or "body". */
export function isTakeLabel(label: string | null | undefined): boolean {
  return Boolean(label && /^(hook0[1-9]|body)$/.test(label));
}
