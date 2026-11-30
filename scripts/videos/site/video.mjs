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

/** ffmpeg arguments: cut from `from` seconds, scale to the site size, H.264, faststart. */
export function encodeArgs(input, output, from) {
  return [
    "-v",
    "error",
    "-y",
    "-ss",
    from.toFixed(2),
    "-i",
    input,
    "-an",
    "-vf",
    `scale=${SITE_SIZE.width}:${SITE_SIZE.height}:flags=lanczos,fps=30,format=yuv420p`,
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
