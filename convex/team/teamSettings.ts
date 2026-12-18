import { siteSignIns } from "../integrations/videoCookies";
import {
  AGENT_MODELS,
  aiLimitProblem,
  MAX_AI_LIMIT_DOLLARS,
  MICROS_PER_DOLLAR,
  MIN_AI_LIMIT_DOLLARS,
  agentSettingsProblem,
  agentSettingsText,
  BUILT_IN_BY_SHAPE,
  BUILT_IN_STYLES,
  type CaptionSetup,
  captionSetupText,
  tidyCaptionSetup,
  MAX_HOUSE_RULES_CHARS,
  NO_AGENT_SETTINGS,
  MAX_STEP_RETRIES,
  MOTION_PRESETS,
  type MotionSetup,
  motionSetupText,
  retryLimit,
  savedLooksText,
  teamInstructionsText,
  tidyMotionSetup,
} from "@takewon/automation-core";
import { skillContent, type TeamAgentContent } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { isOperator } from "../lib/operator";
import { isOurs } from "../integrations/toolkitConnections";
import { publishedTeamAgent } from "../lib/teamAgent/content";
import { agentBriefValidator, agentBriefWith, planModelOptions } from "../lib/agentBrief";
import {
  brandAndMusicOf,
  DEFAULT_PARALLEL_JOBS,
  MAX_PARALLEL_JOBS,
  parallelLimit,
  pump,
} from "../lib/queue";
import { captionSetupOf } from "../lib/captions";
import { PLAN_PREFIX, planModelId } from "../lib/chatgptPlan";
import { getEdition } from "../lib/edition";
import { teamLooksOf } from "../lib/looks";
import { motionSetupOf } from "../lib/motion";
import { editorsOf } from "../lib/exports";
import { DEFAULT_KEEP_DAYS, MAX_KEEP_DAYS, MIN_KEEP_DAYS } from "../lib/inBetween";
import {
  agentSettingsValidator,
  captionSetupValidator,
  editorValidator,
  motionSetupValidator,
  agentSkillValidator,
} from "../tables/validators";

export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    return {
      stepRetries: retryLimit(settings?.stepRetries),
      mostRetries: MAX_STEP_RETRIES,
      // Days a finished run's in-between files are kept before the daily clean-up takes them
      // away; null while the clean-up is off, which it is until the team switches it on.
      clearInBetweenDays: settings?.clearInBetweenDays ?? null,
      clearInBetweenRange: { min: MIN_KEEP_DAYS, max: MAX_KEEP_DAYS, usual: DEFAULT_KEEP_DAYS },
      // The most one run may spend on AI steps, in dollars; null for no limit.
      aiLimit: settings?.aiLimit === undefined ? null : settings.aiLimit / MICROS_PER_DOLLAR,
      aiLimitRange: { min: MIN_AI_LIMIT_DOLLARS, max: MAX_AI_LIMIT_DOLLARS },
      maxParallelJobs: await parallelLimit(ctx, args.organizationId),
      ...(await brandAndMusicOf(ctx, args.organizationId)),
      editors: await editorsOf(ctx, args.organizationId),
      agent: settings?.agent ?? NO_AGENT_SETTINGS,
      // Whether this copy lets a team add its own Anthropic key (self-hosted only), and the
      // team's key by its last characters only (anthropicKey.ts).
      anthropicKeyOffered: getEdition() !== "hosted",
      anthropicKey: settings?.anthropicKey
        ? { hint: settings.anthropicKey.hint, setAt: settings.anthropicKey.setAt }
        : null,
      // Whether this copy offers signing in with ChatGPT (self-hosted only), and who is
      // signed in when someone is (chatgptPlan.ts). Never the tokens.
      chatgptPlanOffered: getEdition() !== "hosted",
      chatgptPlan:
        getEdition() !== "hosted" && settings?.chatgptPlan
          ? {
              email: settings.chatgptPlan.email,
              setAt: settings.chatgptPlan.setAt,
              models: settings.chatgptPlan.models,
            }
          : null,
      // The sites the team has cookies for (Site Sign-Ins), never the cookies (videoCookies.ts).
      siteSignIns: siteSignIns(settings),
      captions: await captionSetupOf(ctx, args.organizationId),
      builtInCaptionStyles: BUILT_IN_STYLES,
      builtInByShape: BUILT_IN_BY_SHAPE,
      motion: await motionSetupOf(ctx, args.organizationId),
      motionPresets: MOTION_PRESETS,
      agentModels: [
        ...AGENT_MODELS.map(({ id, name, note }) => ({ id, name, note })),
        ...planModelOptions(settings),
      ],
      mostHouseRules: MAX_HOUSE_RULES_CHARS,
      mostAllowed: MAX_PARALLEL_JOBS,
      canEdit: MANAGER_ROLES.includes(role),
    };
  },
});

/**
 * Runs settings (jobs at once, tries, the AI limit, clearing in-between files) belong to
 * whoever runs the toolkit: a team on its own toolkit, or the operator on the one they lend.
 * A team on the lent toolkit uses the platform's settings and cannot change them.
 */
async function requireOwnToolkit(ctx: QueryCtx, organizationId: string) {
  if (!(await onLentToolkit(ctx, organizationId))) return;
  if (await isOperator(ctx)) return;
  throw new ConvexError({
    code: "forbidden",
    message: "These are set for everyone on our toolkit. Use your own toolkit to change them.",
  });
}

async function onLentToolkit(ctx: QueryCtx, organizationId: string): Promise<boolean> {
  const connections = await ctx.db
    .query("toolkitConnections")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(10);
  return connections.some((one) => isOurs(one.baseUrl));
}

/** Sets how many jobs the team may have on its toolkit at once. Owners and admins only. */
export const setMaxParallelJobs = mutation({
  args: { organizationId: v.string(), maxParallelJobs: v.number() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    await requireOwnToolkit(ctx, args.organizationId);
    const limit = args.maxParallelJobs;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PARALLEL_JOBS) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Choose a whole number from 1 to ${MAX_PARALLEL_JOBS}.`,
      });
    }
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { maxParallelJobs: limit });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: limit,
      });
    }
    // A higher limit lets waiting jobs start straight away.
    await pump(ctx, args.organizationId);
  },
});

/**
 * Sets the video editors the team uses, which decides the files an export makes. Set
 * once here so no automation step has to ask. Owners and admins only.
 */
export const setEditors = mutation({
  args: { organizationId: v.string(), editors: v.array(editorValidator) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const editors = [...new Set(args.editors)];
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { editors });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        editors,
      });
    }
  },
});

/**
 * Sets how many times a failed step in a run tries again before the run fails and the
 * team is alerted. Zero switches trying again off. Owners and admins only.
 */
export const setStepRetries = mutation({
  args: { organizationId: v.string(), stepRetries: v.number() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    await requireOwnToolkit(ctx, args.organizationId);
    const retries = args.stepRetries;
    if (!Number.isInteger(retries) || retries < 0 || retries > MAX_STEP_RETRIES) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Choose a whole number from 0 to ${MAX_STEP_RETRIES}.`,
      });
    }
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { stepRetries: retries });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        stepRetries: retries,
      });
    }
  },
});

/**
 * Switches the daily clean-up of in-between files on, keeping them `days` after their run
 * finished, or off with null. Owners and admins only.
 */
export const setClearInBetween = mutation({
  args: { organizationId: v.string(), days: v.union(v.null(), v.number()) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    await requireOwnToolkit(ctx, args.organizationId);
    const days = args.days;
    if (
      days !== null &&
      (!Number.isInteger(days) || days < MIN_KEEP_DAYS || days > MAX_KEEP_DAYS)
    ) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Choose a whole number of days from ${MIN_KEEP_DAYS} to ${MAX_KEEP_DAYS}.`,
      });
    }
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    const value = days ?? undefined;
    if (existing) await ctx.db.patch(existing._id, { clearInBetweenDays: value });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        ...(value === undefined ? {} : { clearInBetweenDays: value }),
      });
    }
  },
});

/**
 * Sets the most one run may spend on AI steps, in dollars, or null for no limit. Owners
 * and admins only.
 */
export const setAiLimit = mutation({
  args: { organizationId: v.string(), dollars: v.union(v.null(), v.number()) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    await requireOwnToolkit(ctx, args.organizationId);
    const problem = aiLimitProblem(args.dollars);
    if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
    const aiLimit =
      args.dollars === null ? undefined : Math.round(args.dollars * MICROS_PER_DOLLAR);
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { aiLimit });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        ...(aiLimit === undefined ? {} : { aiLimit }),
      });
    }
  },
});

/**
 * Sets the team's captions: words the transcript gets wrong and how to write them, saved
 * caption styles, and the style each video shape gets. Owners and admins only.
 */
export const setCaptions = mutation({
  args: { organizationId: v.string(), captions: captionSetupValidator },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const tidied = tidyCaptionSetup(args.captions as CaptionSetup);
    if (!tidied.ok) throw new ConvexError({ code: "invalid_input", message: tidied.message });
    const captions = tidied.setup;
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { captions });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        captions,
      });
    }
  },
});

/**
 * Sets the team's Motion settings: the preset its motion graphics start from, how that
 * style is changed, and the names and handle the pieces show. Owners and admins only.
 */
export const setMotion = mutation({
  args: { organizationId: v.string(), motion: motionSetupValidator },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const tidied = tidyMotionSetup(args.motion as Partial<MotionSetup>);
    if (!tidied.ok) throw new ConvexError({ code: "invalid_input", message: tidied.message });
    const motion = tidied.setup;
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    if (existing) await ctx.db.patch(existing._id, { motion });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        motion,
      });
    }
  },
});

/**
 * Sets how the agent works for the team: the model it runs on, house rules it always
 * follows, and the platforms it makes clips for when nobody names any. Owners and admins
 * only.
 */
export const setAgent = mutation({
  args: { organizationId: v.string(), agent: agentSettingsValidator },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const agent = {
      model: args.agent.model,
      houseRules: args.agent.houseRules.trim(),
      platforms: [...new Set(args.agent.platforms)],
    };
    const existing = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    const problem = agentSettingsProblem(
      agent,
      planModelOptions(existing).map((model) => model.id),
    );
    if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
    if (existing) await ctx.db.patch(existing._id, { agent });
    else {
      await ctx.db.insert("teamSettings", {
        organizationId: args.organizationId,
        maxParallelJobs: DEFAULT_PARALLEL_JOBS,
        agent,
      });
    }
  },
});

/**
 * What the agent needs from the team's settings on each turn: the model to run on (null
 * for its own default) and what to be told. Any member: the agent calls it as the person.
 */
export const agentBrief = query({
  args: { organizationId: v.string() },
  returns: agentBriefValidator,
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const own = await publishedTeamAgent(ctx, args.organizationId);
    return await agentBriefWith(ctx, args.organizationId, own?.content ?? null);
  },
});
