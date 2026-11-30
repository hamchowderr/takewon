import {
  checkSkill,
  mergeScanner,
  MAX_SKILL_INSTRUCTIONS_CHARS,
  MAX_SKILL_REFERENCE_CHARS,
  MAX_SKILL_REFERENCES,
  MAX_SKILL_REFERENCES_TOTAL,
  type ScannerReport,
  type SkillCheck,
  skillName,
  type TeamSkill,
} from "@takewon/automation-core";

/**
 * # The skills.sh library, and SkillSpector
 *
 * Skills shared on skills.sh are found and read through the same API Mastra Studio's
 * "install community skills" uses (SKILLS_API_URL, Mastra's default when unset). A skill
 * is copied into the team's draft as plain text: its SKILL.md instructions, its other
 * text files as reference pages, and its licence. Scripts are never copied.
 *
 * SKILL_CHECK_URL points at the skill-check service (packages/skill-check), which runs
 * NVIDIA SkillSpector. Without it only Takewon's own check runs.
 */

const DEFAULT_SKILLS_API = "https://skills-api-production.up.railway.app";
const FETCH_MS = 10_000;
const SCAN_MS = 60_000;

export function skillsApi(): string {
  return (process.env.SKILLS_API_URL?.trim() || DEFAULT_SKILLS_API).replace(/\/+$/, "");
}

async function getJson(url: string, timeoutMs = FETCH_MS): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${response.status} from ${new URL(url).host}`);
  return await response.json();
}

/** One search result. */
export type LibraryHit = {
  /** `owner/repo`. */
  source: string;
  skillId: string;
  name: string;
  installs: number;
};

/** A source and skill id as skills.sh writes them: a repository and a slug. */
const SOURCE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const SKILL_ID = /^[A-Za-z0-9_.:-]{1,120}$/;

export function validLibraryRef(source: string, skillId: string): boolean {
  return SOURCE.test(source) && SKILL_ID.test(skillId) && !source.includes("..");
}

export async function searchLibrary(query: string, limit = 8): Promise<LibraryHit[]> {
  const url = `${skillsApi()}/api/skills?query=${encodeURIComponent(query)}&pageSize=${limit}`;
  const body = (await getJson(url)) as { skills?: unknown[] };
  return (body.skills ?? []).flatMap((raw) => {
    const hit = raw as Record<string, unknown>;
    const source = String(hit.source ?? "");
    const skillId = String(hit.skillId ?? "");
    if (!validLibraryRef(source, skillId)) return [];
    return [
      {
        source,
        skillId,
        name: String(hit.name ?? skillId),
        installs: typeof hit.installs === "number" ? hit.installs : 0,
      },
    ];
  });
}

/** Text files a skill may bring as reference pages. Anything else is left out. */
const TEXT_FILE = /\.(md|markdown|txt|json|ya?ml|csv|tsv)$/i;

/** A skill read from the library, ready to check and copy. */
export type LibrarySkill = {
  skill: TeamSkill;
  /** Every file it has that is not copied, scripts included. */
  leftOut: string[];
  /** Its files as they are, for SkillSpector. */
  files: Array<{ path: string; content: string }>;
};

/** Splits SKILL.md into its frontmatter fields and its body. */
export function parseSkillFile(text: string): { fields: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  const lines = match[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]!);
    if (!line) continue;
    let value = line[2]!.trim();
    // A folded or literal block: the indented lines that follow.
    if (value === ">" || value === "|" || value === ">-" || value === "|-") {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) block.push(lines[++i]!.trim());
      value = block.join(value.startsWith(">") ? " " : "\n");
    }
    fields[line[1]!.toLowerCase()] = value.replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  return { fields, body: match[2]!.trim() };
}

/** Reads a skill's files from the library and turns them into a team skill. */
export async function readLibrarySkill(
  source: string,
  skillId: string,
  now = Date.now(),
): Promise<LibrarySkill> {
  if (!validLibraryRef(source, skillId)) throw new Error("not a skills.sh skill");
  const [owner, repo] = source.split("/");
  const url = `${skillsApi()}/api/skills/${encodeURIComponent(owner!)}/${encodeURIComponent(repo!)}/${encodeURIComponent(skillId)}/files`;
  const body = (await getJson(url)) as { files?: Array<Record<string, unknown>> };
  const files = (body.files ?? []).flatMap((f) =>
    typeof f.path === "string" && typeof f.content === "string" && f.encoding !== "base64"
      ? [{ path: f.path, content: f.content }]
      : typeof f.path === "string"
        ? [{ path: f.path, content: "" }]
        : [],
  );
  const main = files.find((f) => /(^|\/)SKILL\.md$/i.test(f.path));
  if (!main) throw new Error("that skill has no SKILL.md");
  const { fields, body: instructions } = parseSkillFile(main.content);
  const references: Array<{ path: string; content: string }> = [];
  const leftOut: string[] = [];
  let total = 0;
  for (const file of files) {
    if (file === main) continue;
    const fits =
      TEXT_FILE.test(file.path) &&
      !/^agents\//.test(file.path) &&
      file.content.length > 0 &&
      file.content.length <= MAX_SKILL_REFERENCE_CHARS &&
      references.length < MAX_SKILL_REFERENCES &&
      total + file.content.length <= MAX_SKILL_REFERENCES_TOTAL;
    if (fits) {
      references.push({ path: file.path, content: file.content });
      total += file.content.length;
    } else {
      leftOut.push(file.path);
    }
  }
  const skill: TeamSkill = {
    name: skillName(fields.name || skillId) || skillName(skillId),
    description: (fields.description || `${skillId} from ${source}`).slice(0, 500),
    instructions: instructions.slice(0, MAX_SKILL_INSTRUCTIONS_CHARS),
    ...(references.length ? { references } : {}),
    ...(fields.license ? { license: fields.license.slice(0, 200) } : {}),
    ...(fields["user-invocable"] === "true" ? { invocable: true } : {}),
    source: { kind: "library", byName: "", at: now, repo: source, skillId },
  };
  return { skill, leftOut, files };
}

/** Whether this server also runs SkillSpector. */
export function scannerConfigured(): boolean {
  return Boolean(process.env.SKILL_CHECK_URL?.trim());
}

/**
 * SkillSpector's report on a skill's files, or null when the server has no scanner or it
 * could not answer (Takewon's own check still stands then).
 */
export async function scanFiles(
  files: Array<{ path: string; content: string }>,
): Promise<ScannerReport | null> {
  const base = process.env.SKILL_CHECK_URL?.trim();
  if (!base) return null;
  try {
    const response = await fetch(`${base.replace(/\/+$/, "")}/scan`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.SKILL_CHECK_TOKEN
          ? { authorization: `Bearer ${process.env.SKILL_CHECK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({ files }),
      signal: AbortSignal.timeout(SCAN_MS),
    });
    if (!response.ok) return null;
    return (await response.json()) as ScannerReport;
  } catch {
    return null;
  }
}

/** The files SkillSpector reads for a skill held in Takewon: SKILL.md and its pages. */
export function filesOf(skill: TeamSkill): Array<{ path: string; content: string }> {
  const front = [
    "---",
    `name: ${skill.name}`,
    `description: ${JSON.stringify(skill.description)}`,
    "---",
    "",
  ].join("\n");
  return [
    { path: "SKILL.md", content: `${front}${skill.instructions}\n` },
    ...(skill.references ?? []),
  ];
}

/** Takewon's check, with SkillSpector's report added when the server has one. */
export async function fullCheck(
  skill: TeamSkill,
  options: { files?: Array<{ path: string; content: string }>; scripts?: string[] } = {},
): Promise<SkillCheck> {
  const own = checkSkill(skill, { scripts: options.scripts ?? [] });
  const report = await scanFiles(options.files ?? filesOf(skill));
  return report ? mergeScanner(skill, own, report) : own;
}
