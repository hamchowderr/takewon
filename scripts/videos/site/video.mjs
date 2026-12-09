// The shape of every site recording. The app is drawn at 1152x720 CSS pixels, so its text reads
// at the size the site shows it, and the file is scaled up to 1600x1000 (16:10). The browser
// records at the page's own size: it scales a recording down to fit, never up.

export const SITE_SIZE = { width: 1600, height: 1000 };

export function viewportFor() {
  return {
    viewport: { width: 1152, height: 720 },
    deviceScaleFactor: 2,
    size: { width: 1152, height: 720 },
  };
}

/** How long a sped-up wait lasts in the finished video, in seconds. */
export const FAST_SECONDS = 3;

/**
 * The video filter: scale to the site size at 30 fps, with each wait in `fast` (start and end
 * seconds, counted from `from`) played fast so it lasts FAST_SECONDS.
 */
export function videoFilter(fast = []) {
  const look = `scale=${SITE_SIZE.width}:${SITE_SIZE.height}:flags=lanczos,fps=30,format=yuv420p`;
  if (fast.length === 0) return ["-vf", look];
  const parts = [];
  let at = 0;
  for (const [start, end] of fast) {
    parts.push({ start: at, end: start, speed: 1 });
    parts.push({ start, end, speed: Math.max(1, (end - start) / FAST_SECONDS) });
    at = end;
  }
  parts.push({ start: at, end: null, speed: 1 });
  const chains = parts.map(({ start, end, speed }, i) => {
    const range = end === null ? `start=${start}` : `start=${start}:end=${end}`;
    return `[0:v]trim=${range},setpts=(PTS-STARTPTS)/${speed.toFixed(3)}[p${i}]`;
  });
  const joined = `${parts.map((_, i) => `[p${i}]`).join("")}concat=n=${parts.length}:v=1:a=0,${look}[v]`;
  return ["-filter_complex", [...chains, joined].join(";"), "-map", "[v]"];
}

/** ffmpeg arguments: cut from `from` seconds, scale to the site size, H.264, faststart. */
export function encodeArgs(input, output, from, fast = []) {
  return [
    "-v",
    "error",
    "-y",
    "-ss",
    from.toFixed(2),
    "-i",
    input,
    "-an",
    ...videoFilter(fast),
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "20",
    "-movflags",
    "+faststart",
    output,
  ];
}
