import {
  checkIsCurrent,
  checkSkill,
  EMPTY_TEAM_AGENT,
  MAX_TEAM_INSTRUCTIONS_CHARS,
  MAX_VERSION_NOTE_CHARS,
  sameTeamAgent,
  skillChange,
  skillCheckProblem,
  skillFingerprint,
  skillName,
  teamAgentProblem,
  tidyTeamAgent,
  type SkillCheck,
  type TeamAgentContent,
  type TeamSkill,
} from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { MANAGER_ROLES, requireMember } from "./lib/teamAuthz";
import { getCaller } from "./lib/caller";
import {
  filesOf,
  fullCheck,
  type LibraryHit,
  readLibrarySkill,
  scannerConfigured,
  searchLibrary,
  validLibraryRef,
} from "./lib/skillLibrary";
import { skillCheckValidator, teamSkillValidator } from "./tables/validators";
import { agentBriefValidator, agentBriefWith } from "./lib/agentBrief";

/**
 * A team's own agent (the Agent page): its instructions and skills, edited as a draft and
 * published as numbered versions, with every version kept so it can be put back. Members
 * read it and can try it; owners and admins change it. Ordinary turns use only the
 * published version (teamSettings.agentBrief); Try It on the Agent page uses the draft
 * or an earlier version (tryBrief).
 *
 * Nobody writes a skill by hand: Takewon makes or changes one from a chat (saveSkill,
 * called by the agent as the person), or a skill is copied from the skills.sh library
 * (addFromLibrary). Either way the skill check runs (automation-core skill-check.ts, plus
 * SkillSpector when SKILL_CHECK_URL is set), and runs again on publish.
 */

/** How many earlier versions the page lists. */
const HISTORY = 50;

async function teamAgentOf(ctx: QueryCtx | MutationCtx, organizationId: string) {
  return await ctx.db
    .query("teamAgents")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

async function versionOf(ctx: QueryCtx | MutationCtx, organizationId: string, number: number) {
  return await ctx.db
    .query("teamAgentVersions")
    .withIndex("by_organization_number", (q) =>
      q.eq("organizationId", organizationId).eq("number", number),
    )
    .first();
}

/** The published version's content, or null before the first publish. */
export async function publishedTeamAgent(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
): Promise<{ number: number; content: TeamAgentContent } | null> {
  const row = await teamAgentOf(ctx, organizationId);
  if (row?.published === undefined) return null;
  const version = await versionOf(ctx, organizationId, row.published);
  return version ? { number: version.number, content: version.content } : null;
}

/** Where editing starts: the draft, else the published version, else the house rules. */
async function editedContent(ctx: QueryCtx | MutationCtx, organizationId: string) {
  const row = await teamAgentOf(ctx, organizationId);
  if (row?.draft) return { row, content: row.draft };
  const published = await publishedTeamAgent(ctx, organizationId);
  if (published) return { row, content: published.content };
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return {
    row,
    content: { ...EMPTY_TEAM_AGENT, instructions: settings?.agent?.houseRules ?? "" },
  };
}

function checked(content: TeamAgentContent): TeamAgentContent {
  const tidy = tidyTeamAgent(content);
  const problem = teamAgentProblem(tidy);
  if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
  return tidy;
}

/** Keeps `content` as the team's draft. */
async function writeDraft(
  ctx: MutationCtx,
  organizationId: string,
  userId: string,
  content: TeamAgentContent,
) {
  const row = await teamAgentOf(ctx, organizationId);
  const fields = { draft: checked(content), draftBy: userId, draftAt: Date.now() };
  if (row) await ctx.db.patch(row._id, fields);
  else await ctx.db.insert("teamAgents", { organizationId, latest: 0, ...fields });
}

function versionSummary(version: Doc<"teamAgentVersions">) {
  return {
    number: version.number,
    note: version.note ?? null,
    byName: version.byName,
    at: version.at,
    skills: version.content.skills.length,
  };
}

async function callerName(ctx: QueryCtx | MutationCtx) {
  const caller = await getCaller(ctx);
  return caller?.name || caller?.email || "Someone on the team";
}

/** What the Agent page shows: the draft or what is published, each skill's state, the history. */
export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const row = await teamAgentOf(ctx, args.organizationId);
    const published = await publishedTeamAgent(ctx, args.organizationId);
    const { content } = await editedContent(ctx, args.organizationId);
    const versions = await ctx.db
      .query("teamAgentVersions")
      .withIndex("by_organization_number", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(HISTORY);
    const scanner = scannerConfigured();
    return {
      canEdit: MANAGER_ROLES.includes(role),
      published: published?.number ?? null,
      // What is being edited: the draft when there is one, else what the agent uses now.
      content,
      skills: content.skills.map((skill) => ({
        name: skill.name,
        change: row?.draft ? skillChange(skill, published?.content ?? null) : null,
        // A check that ran on older text, or the scanner's half still to come.
        checking:
          !skill.check ||
          !checkIsCurrent(skill) ||
          (scanner && !skill.check.checkers.includes("skillspector")),
      })),
      // Skills the published version has and the draft no longer does.
      removed: row?.draft
        ? (published?.content.skills ?? [])
            .filter((s) => !content.skills.some((d) => d.name === s.name))
            .map((s) => s.name)
        : [],
      hasDraft: row?.draft !== undefined,
      draftAt: row?.draftAt ?? null,
      // Why the draft cannot be published yet, or null.
      blocker: row?.draft ? skillCheckProblem(row.draft.skills) : null,
      scanner,
      versions: versions.map(versionSummary),
    };
  },
});

/** One earlier version in full, to look at before putting it back. */
export const version = query({
  args: { organizationId: v.string(), number: v.number() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const found = await versionOf(ctx, args.organizationId, args.number);
    return found ? { ...versionSummary(found), content: found.content } : null;
  },
});

/** The draft's instructions. The agent goes on using the published version. */
export const saveInstructions = mutation({
  args: { organizationId: v.string(), instructions: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    if (args.instructions.length > MAX_TEAM_INSTRUCTIONS_CHARS) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Instructions can be at most ${MAX_TEAM_INSTRUCTIONS_CHARS} characters.`,
      });
    }
    const { content } = await editedContent(ctx, args.organizationId);
    await writeDraft(ctx, args.organizationId, userId, {
      ...content,
      instructions: args.instructions,
    });
  },
});

/** A skill as Takewon writes it from a chat: what it says, never where it came from. */
const madeSkill = v.object({
  name: v.string(),
  description: v.string(),
  instructions: v.string(),
  references: v.optional(v.array(v.object({ path: v.string(), content: v.string() }))),
  invocable: v.optional(v.boolean()),
});

/**
 * Makes a skill, or changes the one with that name, in the draft. Called by Takewon
 * from a chat, as the person, so only owners and admins can. The check runs at once;
 * SkillSpector's half follows when the server has it. Answers what the check found.
 */
export const saveSkill = mutation({
  args: { organizationId: v.string(), skill: madeSkill },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { content } = await editedContent(ctx, args.organizationId);
    const name = skillName(args.skill.name);
    const before = content.skills.find((s) => s.name === name);
    const skill: TeamSkill = {
      name,
      description: args.skill.description,
      instructions: args.skill.instructions,
      ...(args.skill.references?.length ? { references: args.skill.references } : {}),
      ...(args.skill.invocable ? { invocable: true } : {}),
      ...(before?.license ? { license: before.license } : {}),
      // A library skill Takewon changes is still credited to where it came from.
      source:
        before?.source?.kind === "library"
          ? before.source
          : { kind: "chat", byName: await callerName(ctx), at: Date.now() },
    };
    const tidy = tidyTeamAgent({ instructions: "", skills: [skill] }).skills[0]!;
    const check = checkSkill(tidy);
    const kept = { ...tidy, check };
    const skills = before
      ? content.skills.map((s) => (s.name === name ? kept : s))
      : [...content.skills, kept];
    await writeDraft(ctx, args.organizationId, userId, { ...content, skills });
    if (scannerConfigured() && check.level !== "blocked") {
      await ctx.scheduler.runAfter(0, internal.teamAgent.scanDraftSkill, {
        organizationId: args.organizationId,
        name,
      });
    }
    return {
      name,
      made: !before,
      level: check.level,
      findings: check.findings.filter((f) => f.severity !== "ok").map((f) => f.title),
    };
  },
});

/** Takes a skill out of the draft. */
export const removeSkill = mutation({
  args: { organizationId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { content } = await editedContent(ctx, args.organizationId);
    if (!content.skills.some((s) => s.name === args.name)) {
      throw new ConvexError({
        code: "not_found",
        message: `There is no skill called "${args.name}".`,
      });
    }
    await writeDraft(ctx, args.organizationId, userId, {
      ...content,
      skills: content.skills.filter((s) => s.name !== args.name),
    });
  },
});

/** An owner or admin accepts a skill's warnings, so the draft can be published. */
export const acceptWarnings = mutation({
  args: { organizationId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { content } = await editedContent(ctx, args.organizationId);
    const skill = content.skills.find((s) => s.name === args.name);
    if (!skill) throw new ConvexError({ code: "not_found", message: "That skill is not there." });
    if (skill.check?.level === "blocked") {
      throw new ConvexError({ code: "forbidden", message: "A blocked skill can't be accepted." });
    }
    const accepted = { byName: await callerName(ctx), at: Date.now() };
    await writeDraft(ctx, args.organizationId, userId, {
      ...content,
      skills: content.skills.map((s) => (s.name === args.name ? { ...s, accepted } : s)),
    });
  },
});

/** Throws the draft away, back to what is published. */
export const discardDraft = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const row = await teamAgentOf(ctx, args.organizationId);
    if (row?.draft) {
      await ctx.db.patch(row._id, { draft: undefined, draftBy: undefined, draftAt: undefined });
    }
  },
});

/**
 * Publishes the draft as the next version, which the agent uses from its next message.
 * Every skill is checked again first: a blocked skill, warnings nobody accepted, or a
 * check still running stops it. Refused when nothing changed since the published version.
 */
export const publish = mutation({
  args: { organizationId: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const row = await teamAgentOf(ctx, args.organizationId);
    if (!row?.draft) {
      throw new ConvexError({ code: "invalid_input", message: "There are no changes to publish." });
    }
    const content = checked(row.draft);
    const scanner = scannerConfigured();
    // Takewon's own check, again, on exactly what goes out.
    const skills = content.skills.map((skill) => {
      const own = checkSkill(skill);
      if (own.level === "blocked") return { ...skill, check: own };
      if (!checkIsCurrent(skill) || (scanner && !skill.check?.checkers.includes("skillspector"))) {
        throw new ConvexError({
          code: "invalid_input",
          message: `"${skill.name}" is still being checked. Try again in a moment.`,
        });
      }
      return skill;
    });
    const problem = skillCheckProblem(skills);
    if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
    const published = await publishedTeamAgent(ctx, args.organizationId);
    if (published && sameTeamAgent(published.content, content)) {
      throw new ConvexError({
        code: "invalid_input",
        message: "This is the same as the published version.",
      });
    }
    const note = args.note?.trim().slice(0, MAX_VERSION_NOTE_CHARS) || undefined;
    const number = row.latest + 1;
    await ctx.db.insert("teamAgentVersions", {
      organizationId: args.organizationId,
      number,
      content: { ...content, skills },
      note,
      by: userId,
      byName: await callerName(ctx),
      at: Date.now(),
    });
    await ctx.db.patch(row._id, {
      latest: number,
      published: number,
      draft: undefined,
      draftBy: undefined,
      draftAt: undefined,
    });
    return number;
  },
});

/**
 * Puts an earlier version back into the draft, to look over and publish. Nothing changes
 * for the agent until it is published, and the history keeps every version.
 */
export const restore = mutation({
  args: { organizationId: v.string(), number: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const found = await versionOf(ctx, args.organizationId, args.number);
    if (!found) throw new ConvexError({ code: "not_found", message: "That version is not there." });
    await writeDraft(ctx, args.organizationId, userId, found.content);
  },
});

/**
 * The brief for Try It on the Agent page: the draft (`"draft"`), or a version by number.
 * Any member can try; Takewon calls it as the person. A version that is not there tries
 * the published one.
 */
export const tryBrief = query({
  args: { organizationId: v.string(), version: v.union(v.literal("draft"), v.number()) },
  returns: agentBriefValidator,
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    let own: TeamAgentContent | null;
    if (args.version === "draft") {
      own = (await editedContent(ctx, args.organizationId)).content;
    } else {
      const found = await versionOf(ctx, args.organizationId, args.version);
      own = found?.content ?? (await publishedTeamAgent(ctx, args.organizationId))?.content ?? null;
    }
    return await agentBriefWith(ctx, args.organizationId, own);
  },
});

/** The draft as Takewon reads it in a chat, to change a skill it made before. */
export const draftForAgent = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const { row, content } = await editedContent(ctx, args.organizationId);
    return {
      canEdit: MANAGER_ROLES.includes(role),
      hasDraft: row?.draft !== undefined,
      instructions: content.instructions,
      skills: content.skills.map((s) => ({
        name: s.name,
        description: s.description,
        instructions: s.instructions,
        references: s.references ?? [],
        invocable: s.invocable ?? false,
        check: s.check?.level ?? null,
      })),
    };
  },
});

// --------------------------------------------------------------------------------------
// SkillSpector on a skill in the draft

/** One draft skill, for the scanner. */
export const draftSkill = internalQuery({
  args: { organizationId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const row = await teamAgentOf(ctx, args.organizationId);
    return row?.draft?.skills.find((s) => s.name === args.name) ?? null;
  },
});

/** Keeps a check on a draft skill, if the skill still says what was checked. */
export const keepCheck = internalMutation({
  args: { organizationId: v.string(), name: v.string(), check: skillCheckValidator },
  handler: async (ctx, args) => {
    const row = await teamAgentOf(ctx, args.organizationId);
    if (!row?.draft) return;
    const skills = row.draft.skills.map((s) =>
      s.name === args.name && skillFingerprint(s) === args.check.fingerprint
        ? { ...s, check: args.check }
        : s,
    );
    await ctx.db.patch(row._id, { draft: { ...row.draft, skills } });
  },
});

/** Runs the full check (with SkillSpector) on a skill Takewon made, then keeps it. */
export const scanDraftSkill = internalAction({
  args: { organizationId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const skill = await ctx.runQuery(internal.teamAgent.draftSkill, args);
    if (!skill) return;
    const check: SkillCheck = await fullCheck(skill, { files: filesOf(skill) });
    // The scanner could not answer: Takewon's own check stands, marked as the only one,
    // so publishing is not held up for ever.
    await ctx.runMutation(internal.teamAgent.keepCheck, {
      ...args,
      check: check.checkers.includes("skillspector")
        ? check
        : {
            ...check,
            checkers: [...check.checkers, "skillspector"],
            findings: [
              ...check.findings,
              {
                severity: "ok" as const,
                title: "SkillSpector",
                detail: "Could not be reached, so only takewon's own check ran.",
              },
            ],
          },
    });
  },
});

// --------------------------------------------------------------------------------------
// The skills.sh library

/** Who may look at the library: any member. Adding needs an owner or admin. */
export const authorize = internalQuery({
  args: { organizationId: v.string(), manage: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.manage ? MANAGER_ROLES : undefined,
    );
    return { userId, byName: await callerName(ctx) };
  },
});

const libraryResult = v.object({
  source: v.string(),
  skillId: v.string(),
  name: v.string(),
  description: v.string(),
  installs: v.number(),
  level: v.union(v.literal("passed"), v.literal("warnings"), v.literal("blocked"), v.null()),
  warnings: v.number(),
});

/**
 * Searches skills.sh. Each result is read and given Takewon's own check, so the list
 * already says Passed, a warning count or Blocked; SkillSpector runs when one is opened.
 */
export const searchSkills = action({
  args: { organizationId: v.string(), query: v.string() },
  returns: v.array(libraryResult),
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.teamAgent.authorize, {
      organizationId: args.organizationId,
      manage: false,
    });
    const query = args.query.trim().slice(0, 100);
    if (query.length < 2) return [];
    let hits: LibraryHit[];
    try {
      hits = await searchLibrary(query);
    } catch {
      throw new ConvexError({
        code: "unavailable",
        message: "skills.sh could not be reached. Try again in a moment.",
      });
    }
    return await Promise.all(
      hits.map(async (hit) => {
        try {
          const read = await readLibrarySkill(hit.source, hit.skillId);
          const check = checkSkill(read.skill, { scripts: read.leftOut });
          return {
            ...hit,
            description: read.skill.description,
            level: check.level,
            warnings: check.findings.filter((f) => f.severity === "warning").length,
          };
        } catch {
          return { ...hit, description: "", level: null, warnings: 0 };
        }
      }),
    );
  },
});

/** One library skill, read and fully checked, to look at before adding it. */
export const previewSkill = action({
  args: { organizationId: v.string(), source: v.string(), skillId: v.string() },
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.teamAgent.authorize, {
      organizationId: args.organizationId,
      manage: false,
    });
    const read = await readOrRefuse(args.source, args.skillId);
    const check = await fullCheck(read.skill, { files: read.files, scripts: read.leftOut });
    return { skill: { ...read.skill, check }, leftOut: read.leftOut };
  },
});

async function readOrRefuse(source: string, skillId: string) {
  if (!validLibraryRef(source, skillId)) {
    throw new ConvexError({ code: "invalid_input", message: "That is not a skills.sh skill." });
  }
  try {
    return await readLibrarySkill(source, skillId);
  } catch {
    throw new ConvexError({
      code: "unavailable",
      message: "That skill could not be read from skills.sh. Try again in a moment.",
    });
  }
}

/**
 * Copies a library skill into the draft, checked again as it is copied. A blocked skill
 * is refused for everyone; one with warnings only when `acceptWarnings` says an owner or
 * admin read them.
 */
export const addFromLibrary = action({
  args: {
    organizationId: v.string(),
    source: v.string(),
    skillId: v.string(),
    acceptWarnings: v.boolean(),
  },
  handler: async (ctx, args): Promise<string> => {
    const { byName } = await ctx.runQuery(internal.teamAgent.authorize, {
      organizationId: args.organizationId,
      manage: true,
    });
    const read = await readOrRefuse(args.source, args.skillId);
    const check = await fullCheck(read.skill, { files: read.files, scripts: read.leftOut });
    if (check.level === "blocked") {
      throw new ConvexError({
        code: "forbidden",
        message: "The skill check blocked this skill, so it can't be added.",
      });
    }
    if (check.level === "warnings" && !args.acceptWarnings) {
      throw new ConvexError({
        code: "invalid_input",
        message: "Read and accept the warnings before adding this skill.",
      });
    }
    const now = Date.now();
    const skill: TeamSkill = {
      ...read.skill,
      source: { ...read.skill.source!, byName, at: now },
      // SkillSpector could not answer: mark it as tried, as scanDraftSkill does.
      check:
        scannerConfigured() && !check.checkers.includes("skillspector")
          ? { ...check, checkers: [...check.checkers, "skillspector"] }
          : check,
      ...(check.level === "warnings" ? { accepted: { byName, at: now } } : {}),
    };
    await ctx.runMutation(internal.teamAgent.addSkill, {
      organizationId: args.organizationId,
      skill,
    });
    return skill.name;
  },
});

/** Puts a checked library skill into the draft. A skill with the same name is refused. */
export const addSkill = internalMutation({
  args: { organizationId: v.string(), skill: teamSkillValidator },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { content } = await editedContent(ctx, args.organizationId);
    if (content.skills.some((s) => s.name === args.skill.name)) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Your agent already has a skill called "${args.skill.name}".`,
      });
    }
    await writeDraft(ctx, args.organizationId, userId, {
      ...content,
      skills: [...content.skills, args.skill],
    });
  },
});
