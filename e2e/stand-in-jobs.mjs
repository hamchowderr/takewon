// The two toolkit jobs the stand-in runs for real: Python and FFmpeg compose, with the
// details and camera cuts of a file read by ffprobe and FFmpeg.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { FILES, made } from "./stand-in-media.mjs";

let jobs = 0;

function run(command, args) {
  return new Promise((resolve, reject) =>
    execFile(command, args, { timeout: 120_000, maxBuffer: 1 << 24 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr || error.message)) : resolve(stdout),
    ),
  );
}

/** /v1/code/execute/python: the code becomes the body of a function, as the toolkit does. */
export async function python(body) {
  const indented = String(body.code)
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  const script = join(made, `job-${++jobs}.py`);
  writeFileSync(
    script,
    `import json\ndef execute_code():\n${indented}\nprint(json.dumps({"result": execute_code()}))\n`,
  );
  return JSON.parse(await run("python3", [script]));
}

/** A file's details, as the toolkit's metadata request gives them. */
export async function probe(file) {
  const read = JSON.parse(
    await run("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", file]),
  );
  const video = read.streams.find((one) => one.codec_type === "video");
  return {
    duration: Number(read.format.duration),
    format: read.format.format_name,
    has_video: Boolean(video),
    has_audio: read.streams.some((one) => one.codec_type === "audio"),
    width: video?.width,
    height: video?.height,
    fps: 25,
    video_codec: video?.codec_name,
  };
}

/** A file's camera cuts, found by FFmpeg's scene change score. */
export async function cutsIn(file) {
  const log = await new Promise((resolve) =>
    execFile(
      "ffmpeg",
      ["-i", file, "-filter:v", "select='gt(scene,0.3)',showinfo", "-f", "null", "-"],
      { timeout: 120_000, maxBuffer: 1 << 24 },
      (_error, _stdout, stderr) => resolve(stderr),
    ),
  );
  const cuts = [...String(log).matchAll(/pts_time:([\d.]+)/g)].map((match) => Number(match[1]));
  return { duration: (await probe(file)).duration, cuts };
}

/** /v1/ffmpeg/compose: the same command the toolkit builds, with its files served here. */
export async function compose(body) {
  const flags = (options = []) =>
    options.flatMap((o) => (o.argument == null ? [o.option] : [o.option, String(o.argument)]));
  const args = ["-y", ...flags(body.global_options)];
  for (const input of body.inputs) args.push(...flags(input.options), "-i", input.file_url);
  if (body.filters?.length)
    args.push("-filter_complex", body.filters.map((f) => f.filter).join(";"));
  // Named as the real toolkit names them: the job id, then the output's number.
  const job = randomUUID();
  const outputs = body.outputs.map((output, index) => {
    const format = output.options.find((o) => o.option === "-f")?.argument;
    const extension = format === "image2" ? "png" : (format ?? "mp4");
    const file = join(made, `${job}_output_${index}.${extension}`);
    args.push(...flags(output.options), file);
    return file;
  });
  await run("ffmpeg", args);
  return outputs.map((file) => ({ file_url: `${FILES}/stand-in/made/${basename(file)}` }));
}
