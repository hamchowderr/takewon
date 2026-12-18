/**
 * The chat agent's skills (Mastra agent `skills`): the FFmpeg know-how it loads only when a
 * job needs it, so it costs nothing on other turns. Each folder under packages/agent/skills
 * holds a SKILL.md and its references:
 *
 * - `team-ffmpeg-steps`: writing a team's own FFmpeg step (the compose request, formats, errors).
 * - `ffmpeg-video-edits` / `ffmpeg-audio-edits`: worked team steps, each tried on a real
 *   FFmpeg by packages/step-catalog/test/agent-skills.test.ts.
 *
 * These are Takewon's own, written for editing through the toolkit. The paid FFmpeg skills
 * plugin is a separate product and is not part of this repository.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { packageRelative } from "../../lib/env";

/** Where the skill folders are: packages/agent/skills here, /app/skills in the image. */
export const SKILLS_DIR = packageRelative("./skills");

/** Every skill folder (one with a SKILL.md), as absolute paths. */
export function chatSkillPaths(dir = SKILLS_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(dir, entry.name, "SKILL.md")))
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

/** The name and description of each built-in skill, from its SKILL.md frontmatter. */
export function builtInSkillSummaries(
  dir = SKILLS_DIR,
): Array<{ name: string; description: string }> {
  return chatSkillPaths(dir).map((folder) => {
    const text = readFileSync(path.join(folder, "SKILL.md"), "utf8");
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
    const field = (key: string) =>
      new RegExp(`^${key}:\\s*(.*)$`, "m")
        .exec(front)?.[1]
        ?.trim()
        .replace(/^(["'])(.*)\1$/, "$2");
    return {
      name: field("name") || path.basename(folder),
      description: field("description") ?? "",
    };
  });
}
