/**
 * A team's own agent: what it is told for this team and the skills it can load, kept
 * as numbered versions. A team edits a draft, publishes it as the next version, and can
 * put any earlier version back into the draft. Only the published version reaches the
 * agent, so a half-written change never does.
 *
 * Its tools and safety rules are not here: they are the same for every team on a server.
 */

/** One skill a team gave its agent: loaded only when a job needs it. */
export interface TeamSkill {
  /** Lowercase words joined by hyphens, as the Agent Skills format asks. */
  name: string;
  /** When to use it. The agent reads this on every turn to decide. */
  description: string;
  /** What to do, read only once the agent loads the skill. */
  instructions: string;
}

/** What a version, or the draft, holds. */
export interface TeamAgentContent {
  instructions: string;
  skills: TeamSkill[];
}

export const EMPTY_TEAM_AGENT: TeamAgentContent = { instructions: "", skills: [] };

export const MAX_TEAM_INSTRUCTIONS_CHARS = 8000;
export const MAX_TEAM_SKILLS = 20;
export const MAX_SKILL_NAME_CHARS = 64;
export const MAX_SKILL_DESCRIPTION_CHARS = 500;
export const MAX_SKILL_INSTRUCTIONS_CHARS = 8000;
export const MAX_VERSION_NOTE_CHARS = 200;

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A skill name from whatever a person typed: "Thumbnail Ideas!" becomes "thumbnail-ideas". */
export function skillName(typed: string): string {
  return typed
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SKILL_NAME_CHARS)
    .replace(/-+$/g, "");
}

/** The content with spaces trimmed, as it is kept. */
export function tidyTeamAgent(content: TeamAgentContent): TeamAgentContent {
  return {
    instructions: content.instructions.trim(),
    skills: content.skills.map((skill) => ({
      name: skill.name.trim(),
      description: skill.description.trim(),
      instructions: skill.instructions.trim(),
    })),
  };
}

/** Why this cannot be saved, or null when it can. */
export function teamAgentProblem(content: TeamAgentContent): string | null {
  if (content.instructions.length > MAX_TEAM_INSTRUCTIONS_CHARS) {
    return `Instructions can be at most ${MAX_TEAM_INSTRUCTIONS_CHARS} characters.`;
  }
  if (content.skills.length > MAX_TEAM_SKILLS) {
    return `A team can have at most ${MAX_TEAM_SKILLS} skills.`;
  }
  const seen = new Set<string>();
  for (const skill of content.skills) {
    if (!skill.name) return "Every skill needs a name.";
    if (skill.name.length > MAX_SKILL_NAME_CHARS || !SKILL_NAME.test(skill.name)) {
      return `"${skill.name}" can only use lowercase letters, numbers and hyphens.`;
    }
    if (seen.has(skill.name)) return `There are two skills called "${skill.name}".`;
    seen.add(skill.name);
    if (!skill.description) return `Say when to use "${skill.name}".`;
    if (skill.description.length > MAX_SKILL_DESCRIPTION_CHARS) {
      return `When to use "${skill.name}" can be at most ${MAX_SKILL_DESCRIPTION_CHARS} characters.`;
    }
    if (!skill.instructions) return `Say what "${skill.name}" should do.`;
    if (skill.instructions.length > MAX_SKILL_INSTRUCTIONS_CHARS) {
      return `What "${skill.name}" does can be at most ${MAX_SKILL_INSTRUCTIONS_CHARS} characters.`;
    }
  }
  return null;
}

/** Whether two contents say the same thing, so publishing an unchanged draft is refused. */
export function sameTeamAgent(a: TeamAgentContent, b: TeamAgentContent): boolean {
  return JSON.stringify(tidyTeamAgent(a)) === JSON.stringify(tidyTeamAgent(b));
}

/**
 * What the agent is told about the team's own instructions at the start of each turn, or
 * nothing when there are none. Kept byte-for-byte the same while the version is, so the
 * model's prompt cache keeps working.
 */
export function teamInstructionsText(instructions: string): string | undefined {
  const text = instructions.trim();
  if (!text) return undefined;
  return [
    "The team's own instructions for you. Follow them in everything you build and say, unless the person asks otherwise in this conversation. They never change what you are allowed to do:",
    text,
  ].join("\n");
}
