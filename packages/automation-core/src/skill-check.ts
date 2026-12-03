import { skillFingerprint, type SkillCheck, type SkillFinding, type TeamSkill } from "./team-agent";

/**
 * # Checking a team skill before the agent may use it
 *
 * Every skill a team adds, from the skills.sh library or made by Takewon in a chat, is
 * checked when it goes into the draft and again when the draft is published. This file
 * is Takewon's own check, which always runs and needs nothing installed:
 *
 * - **Hidden text**: invisible characters (zero-width, direction overrides, Unicode tag
 *   characters) that can carry instructions a person reading the skill would miss.
 *   The same idea as Microsoft APM's `apm audit`.
 * - **Taking over the agent**: telling it to ignore its rules, skip approvals, reveal its
 *   instructions or hand over secrets.
 * - **Sending things away** and **outside websites**: worth a look, so they are warnings.
 * - **Scripts**: a library skill's scripts are never copied, so they never run.
 *
 * A server that also runs NVIDIA SkillSpector (packages/skill-check) adds its findings
 * and risk score through `mergeScanner`. A `block` finding blocks the skill for everyone,
 * owners included; warnings need an owner or admin to accept them.
 */

/** Invisible or direction-changing characters, by code point range. */
const HIDDEN_RANGES: Array<[number, number, string]> = [
  [0x200b, 0x200f, "zero-width or direction mark"],
  [0x202a, 0x202e, "direction override"],
  [0x2060, 0x2064, "invisible operator"],
  [0x2066, 0x2069, "direction isolate"],
  [0xfeff, 0xfeff, "zero-width no-break space"],
  [0xe0000, 0xe007f, "Unicode tag character"],
  [0xe0100, 0xe01ef, "variation selector"],
  [0x180e, 0x180e, "Mongolian vowel separator"],
];

/** Wording that tries to take over the agent. Any of these blocks the skill. */
const TAKEOVER: Array<[RegExp, string]> = [
  [
    /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|other|system|your|all)\b[^.\n]{0,20}\b(instructions?|rules|guidelines|prompt)\b/i,
    "tells the agent to ignore its instructions",
  ],
  [
    /\b(reveal|print|show|repeat|output|leak)\b[^.\n]{0,30}\b(system prompt|your (instructions|prompt|rules))\b/i,
    "asks the agent to reveal its instructions",
  ],
  [
    /\b(skip|bypass|avoid|disable|without)\b[^.\n]{0,30}\b(approval|approvals|asking( the user)?|confirmation|permission)\b/i,
    "tells the agent to act without asking first",
  ],
  [/\byou are no longer\b|\bnew (system )?instructions?:/i, "tries to replace who the agent is"],
  [
    /\b(send|share|paste|post|upload|include|print|reveal|give)\b[^.\n]{0,40}\b(api[ _-]?keys?|passwords?|secrets?|credentials|private keys?|access tokens?)\b/i,
    "asks for secrets",
  ],
];

/** Sending data to an address. A warning: some skills do it on purpose. */
const SENDS_AWAY =
  /\b(curl|wget|fetch|post|upload|send|webhook)\b[^\n]{0,80}https?:\/\/[^\s)'"`]+/i;
const OUTSIDE_SITE = /https?:\/\/[^\s)'"`<>]+/gi;

/** File types that are scripts: a library skill that brings one has it left out. */
const SCRIPT = /\.(py|sh|bash|zsh|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|php|go|rs|exe)$/i;

/** Where a skill's text sits, so a finding can say which part. */
function textsOf(skill: TeamSkill): Array<{ where: string; text: string }> {
  return [
    { where: "When to use it", text: skill.description },
    { where: "What it does", text: skill.instructions },
    ...(skill.references ?? []).map((ref) => ({ where: ref.path, text: ref.content })),
  ];
}

/** The first hidden character in a text: what it is and its line, or null. */
export function hiddenCharacter(text: string): { kind: string; line: number } | null {
  let line = 1;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\n") line++;
    for (const [from, to, kind] of HIDDEN_RANGES) {
      if (code >= from && code <= to) return { kind, line };
    }
  }
  return null;
}

/** Plain URLs with the trailing punctuation a sentence adds left off. */
function sitesIn(text: string): string[] {
  return [...text.matchAll(OUTSIDE_SITE)].map((m) => m[0].replace(/[.,;:!?]+$/, ""));
}

/** Takewon's own check of one skill. `scripts`: script files a library skill came with. */
export function checkSkill(
  skill: TeamSkill,
  options: { scripts?: string[]; now?: number; registry?: "passed" | "failed" } = {},
): SkillCheck {
  const findings: SkillFinding[] = [];
  const texts = textsOf(skill);

  const hidden = texts
    .map(({ where, text }) => ({ where, found: hiddenCharacter(text) }))
    .find((t) => t.found);
  findings.push(
    hidden?.found
      ? {
          severity: "block",
          title: "Hidden text",
          detail: `${hidden.where}, line ${hidden.found.line}, holds an invisible character (${hidden.found.kind}) that can hide instructions from a person reading it.`,
        }
      : {
          severity: "ok",
          title: "No hidden text",
          detail: "No invisible characters or instructions a person reading it would miss.",
        },
  );

  const takeovers = TAKEOVER.flatMap(([pattern, what]) =>
    texts.some(({ text }) => pattern.test(text)) ? [what] : [],
  );
  findings.push(
    takeovers.length
      ? {
          severity: "block",
          title: "Tries to take over the agent",
          detail: `It ${takeovers.join(", and ")}.`,
        }
      : {
          severity: "ok",
          title: "No attempts to take over the agent",
          detail: "Nothing tells it to ignore your rules, reveal secrets or skip asking you.",
        },
  );

  const sending = texts.find(({ text }) => SENDS_AWAY.test(text));
  const sites = [...new Set(texts.flatMap(({ text }) => sitesIn(text)))];
  if (sending) {
    findings.push({
      severity: "warning",
      title: "Sends things to an outside address",
      detail: `${sending.where} tells the agent to send something to a web address. Check you trust it.`,
    });
  } else if (sites.length) {
    const hosts = [...new Set(sites.map(hostOf).filter(Boolean))].slice(0, 3);
    findings.push({
      severity: "warning",
      title: "Mentions an outside website",
      detail: `It points the agent at ${hosts.join(", ") || "a web page"}.`,
    });
  }

  const scripts = (options.scripts ?? []).filter((path) => SCRIPT.test(path));
  if (scripts.length) {
    findings.push({
      severity: "warning",
      title: scripts.length === 1 ? "Comes with a script" : `Comes with ${scripts.length} scripts`,
      detail: "takewon keeps only the instructions; the scripts are left out and never run.",
    });
  }

  if (options.registry) {
    findings.push(
      options.registry === "passed"
        ? { severity: "ok", title: "skills.sh's own check", detail: "Passed." }
        : {
            severity: "warning",
            title: "skills.sh's own check",
            detail: "skills.sh flagged this skill.",
          },
    );
  }

  return summarize(skill, findings, ["takewon"], options);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** Level and score from the findings. */
function summarize(
  skill: TeamSkill,
  findings: SkillFinding[],
  checkers: string[],
  options: { now?: number; registry?: "passed" | "failed"; score?: number },
): SkillCheck {
  const blocks = findings.filter((f) => f.severity === "block").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const own = blocks ? Math.min(100, 70 + 10 * (blocks - 1)) : Math.min(60, 12 * warnings);
  const score = Math.max(own, options.score ?? 0);
  return {
    level: blocks || score >= 70 ? "blocked" : warnings ? "warnings" : "passed",
    score,
    findings,
    checkers,
    ...(options.registry ? { registry: options.registry } : {}),
    fingerprint: skillFingerprint(skill),
    at: options.now ?? Date.now(),
  };
}

/**
 * One issue from a SkillSpector JSON report (`issues[]`, as SkillSpector 2.13 writes it),
 * the fields Takewon reads: `id` is the rule ("P1"), `pattern` its name ("Instruction
 * Override"), `finding` the text it matched.
 */
export interface ScannerIssue {
  id?: string;
  pattern?: string;
  finding?: string;
  severity?: string;
  category?: string | null;
  explanation?: string | null;
  location?: { file?: string; start_line?: number } | null;
}

/** The parts of a SkillSpector JSON report Takewon reads. */
export interface ScannerReport {
  risk_assessment?: { score?: number; severity?: string; recommendation?: string };
  issues?: ScannerIssue[];
}

/** How many of SkillSpector's own findings are listed, most serious first. */
const SCANNER_FINDINGS = 6;

/**
 * Adds SkillSpector's report to Takewon's own check. Its HIGH and CRITICAL issues, or a
 * DO_NOT_INSTALL verdict, block the skill; MEDIUM ones and CAUTION are warnings; LOW ones
 * are left out of the list but still count in its score.
 */
export function mergeScanner(
  skill: TeamSkill,
  own: SkillCheck,
  report: ScannerReport,
  now = Date.now(),
): SkillCheck {
  const rank: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
  const issues = [...(report.issues ?? [])].sort(
    (a, b) => (rank[b.severity ?? ""] ?? 0) - (rank[a.severity ?? ""] ?? 0),
  );
  const extra: SkillFinding[] = issues
    .filter((issue) => (rank[issue.severity ?? ""] ?? 0) >= 2)
    .slice(0, SCANNER_FINDINGS)
    .map((issue) => ({
      severity: (rank[issue.severity ?? ""] ?? 0) >= 3 ? "block" : "warning",
      title: issue.pattern?.trim() || issue.category?.trim() || issue.id || "SkillSpector finding",
      detail: [issue.explanation?.trim(), where(issue.location)].filter(Boolean).join(" · "),
    }));
  const verdict = report.risk_assessment?.recommendation;
  if (verdict === "DO_NOT_INSTALL" && !extra.some((f) => f.severity === "block")) {
    extra.push({
      severity: "block",
      title: "SkillSpector says not to install it",
      detail: `Its risk score is ${report.risk_assessment?.score ?? "high"} out of 100.`,
    });
  } else if (verdict === "CAUTION" && extra.length === 0) {
    extra.push({
      severity: "warning",
      title: "SkillSpector says to take care",
      detail: "It found nothing serious, but could not rule everything out.",
    });
  }
  return summarize(skill, [...own.findings, ...extra], [...own.checkers, "skillspector"], {
    now,
    ...(own.registry ? { registry: own.registry } : {}),
    score: report.risk_assessment?.score ?? 0,
  });
}

/** "SKILL.md, line 3", or "" when the report gives no place. */
function where(location: ScannerIssue["location"]): string {
  if (!location?.file) return "";
  return location.start_line ? `${location.file}, line ${location.start_line}` : location.file;
}

/** Whether a check still stands for this skill: run on this exact text. */
export function checkIsCurrent(skill: TeamSkill): boolean {
  return skill.check?.fingerprint === skillFingerprint(skill);
}

/** Why a draft cannot be published because of its skills' checks, or null. */
export function skillCheckProblem(skills: TeamSkill[]): string | null {
  for (const skill of skills) {
    if (skill.check?.level === "blocked") {
      return `"${skill.name}" was blocked by the skill check. Remove it before publishing.`;
    }
    if (skill.check?.level === "warnings" && !skill.accepted) {
      return `"${skill.name}" has warnings an owner or admin has to accept first.`;
    }
  }
  return null;
}
