/**
 * A team's own agent: what it is told for this team and the skills it can load, kept
 * as numbered versions. A team edits a draft, publishes it as the next version, and can
 * put any earlier version back into the draft. Only the published version reaches the
 * agent, so a half-written change never does.
 *
 * Its tools and safety rules are not here: they are the same for every team on a server.
 */

/** A page a skill brings along, read with `skill_read` only when the skill needs it. */
export interface SkillReference {
  /** Where it sits in the skill, such as `checklist.md` or `references/style.md`. */
  path: string;
  content: string;
}

/** Where a skill came from and who made it. */
export interface SkillSource {
  /** Made by Takewon in a chat, copied from the skills.sh library, or typed in by hand. */
  kind: "chat" | "library" | "written";
  /** The person it was made with, or who added it. */
  byName: string;
  at: number;
  /** From the library: the repository (`owner/repo`) and the skill's id in it. */
  repo?: string;
  skillId?: string;
}

/** One thing the skill check found. */
export interface SkillFinding {
  /** `ok`: checked and fine. `warning`: someone has to accept it. `block`: never allowed. */
  severity: "ok" | "warning" | "block";
  title: string;
  detail: string;
}

/** What the skill check said about a skill (./skill-check.ts). */
export interface SkillCheck {
  level: "passed" | "warnings" | "blocked";
  /** 0 to 100: higher is riskier. */
  score: number;
  findings: SkillFinding[];
  /** Which checks ran: Takewon's own, and SkillSpector when the server has it. */
  checkers: string[];
  /** The skills.sh audit for a library skill, when it has one. */
  registry?: "passed" | "failed";
  /** The content it was run on (`skillFingerprint`), so a changed skill is checked again. */
  fingerprint: string;
  at: number;
}

/** One skill a team gave its agent: loaded only when a job needs it. */
export interface TeamSkill {
  /** Lowercase words joined by hyphens, as the Agent Skills format asks. */
  name: string;
  /** When to use it. The agent reads this on every turn to decide. */
  description: string;
  /** What to do, read only once the agent loads the skill. */
  instructions: string;
  /** Pages the skill brings along, such as a client's style sheet. */
  references?: SkillReference[];
  /** A library skill's licence, kept so its author is credited. */
  license?: string;
  /** Someone can call it by name in a chat ("use hook-ideas"). */
  invocable?: boolean;
  source?: SkillSource;
  check?: SkillCheck;
  /** An owner or admin accepted the check's warnings. */
  accepted?: { byName: string; at: number };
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
export const MAX_SKILL_INSTRUCTIONS_CHARS = 20000;
export const MAX_VERSION_NOTE_CHARS = 200;
export const MAX_SKILL_REFERENCES = 10;
export const MAX_SKILL_REFERENCE_CHARS = 20000;
/** All of a skill's pages together. */
export const MAX_SKILL_REFERENCES_TOTAL = 40000;
/** Everything in a draft or version, so it stays well inside one Convex document. */
export const MAX_TEAM_AGENT_CHARS = 600000;
export const MAX_SKILL_PATH_CHARS = 200;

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
      ...skill,
      name: skill.name.trim(),
      description: skill.description.trim(),
      instructions: skill.instructions.trim(),
      ...(skill.references
        ? {
            references: skill.references.map((ref) => ({
              path: ref.path.trim(),
              content: ref.content,
            })),
          }
        : {}),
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
  if (JSON.stringify(content).length > MAX_TEAM_AGENT_CHARS) {
    return "Your agent's instructions and skills are too long together. Remove a skill first.";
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
    const refs = skill.references ?? [];
    if (refs.length > MAX_SKILL_REFERENCES) {
      return `"${skill.name}" can bring at most ${MAX_SKILL_REFERENCES} pages.`;
    }
    if (refs.reduce((sum, ref) => sum + ref.content.length, 0) > MAX_SKILL_REFERENCES_TOTAL) {
      return `The pages "${skill.name}" brings can be at most ${MAX_SKILL_REFERENCES_TOTAL} characters together.`;
    }
    const paths = new Set<string>();
    for (const ref of refs) {
      if (!ref.path || ref.path.length > MAX_SKILL_PATH_CHARS || !SKILL_PATH.test(ref.path)) {
        return `"${skill.name}" has a page with a name that can't be used: "${ref.path}".`;
      }
      if (paths.has(ref.path)) return `"${skill.name}" has two pages called "${ref.path}".`;
      paths.add(ref.path);
      if (ref.content.length > MAX_SKILL_REFERENCE_CHARS) {
        return `"${ref.path}" in "${skill.name}" can be at most ${MAX_SKILL_REFERENCE_CHARS} characters.`;
      }
    }
  }
  return null;
}

/** A reference page's path: plain folders and a file name, never `..` or a leading slash. */
const SKILL_PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** What the agent actually gets from a skill: everything but where it came from and its check. */
export function skillContent(skill: TeamSkill) {
  return {
    name: skill.name,
    description: skill.description,
    instructions: skill.instructions,
    references: (skill.references ?? []).map((ref) => ({ path: ref.path, content: ref.content })),
    invocable: skill.invocable ?? false,
  };
}

/**
 * A short fingerprint of what a skill tells the agent, so a check is known to be for this
 * exact text (FNV-1a over the content, as hex). Not for security: only to notice a change.
 */
export function skillFingerprint(skill: TeamSkill): string {
  const text = JSON.stringify(skillContent(skill));
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${hash.toString(16)}`;
}

/** Whether two contents say the same thing, so publishing an unchanged draft is refused. */
export function sameTeamAgent(a: TeamAgentContent, b: TeamAgentContent): boolean {
  const said = (content: TeamAgentContent) => {
    const tidy = tidyTeamAgent(content);
    return JSON.stringify({
      instructions: tidy.instructions,
      skills: tidy.skills.map(skillContent),
    });
  };
  return said(a) === said(b);
}

/** How a skill in the draft differs from the published version: new, changed or the same. */
export function skillChange(
  skill: TeamSkill,
  published: TeamAgentContent | null,
): "new" | "changed" | null {
  const before = published?.skills.find((s) => s.name === skill.name);
  if (!before) return "new";
  return JSON.stringify(skillContent(before)) === JSON.stringify(skillContent(skill))
    ? null
    : "changed";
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
