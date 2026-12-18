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
 * The parts of a take: each wait in `fast` (start and end seconds) plays fast so it lasts
 * FAST_SECONDS; the rest plays at normal speed. `at` is where a part starts in the finished video.
 */
export function timeline(fast = []) {
  const parts = [];
  let from = 0;
  let at = 0;
  for (const [start, end] of fast) {
    parts.push({ start: from, end: start, speed: 1, at });
    at += start - from;
    const speed = Math.max(1, (end - start) / FAST_SECONDS);
    parts.push({ start, end, speed, at });
    at += (end - start) / speed;
    from = end;
  }
  parts.push({ start: from, end: null, speed: 1, at });
  return parts;
}

/**
 * The video filter: scale to the site size at 30 fps, with each wait in `fast` played fast.
 * One setpts expression retimes the single stream, and fps=30 drops the frames a fast part
 * squeezes together, so nothing is buffered (trimming the input into parts held a whole
 * ten-minute take in memory and ran out of it).
 */
export function videoFilter(fast = []) {
  const look = `scale=${SITE_SIZE.width}:${SITE_SIZE.height}:flags=lanczos,fps=30,format=yuv420p`;
  if (fast.length === 0) return ["-vf", look];
  const parts = timeline(fast);
  const piece = ({ start, speed, at }) =>
    `${at.toFixed(3)}+(T-${start.toFixed(3)})/${speed.toFixed(3)}`;
  let expr = piece(parts.at(-1));
  for (const part of parts.slice(0, -1).reverse()) {
    expr = `if(lt(T,${part.end.toFixed(3)}),${piece(part)},${expr})`;
  }
  return ["-vf", `setpts='(${expr})/TB',${look}`];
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
