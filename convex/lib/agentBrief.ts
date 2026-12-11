import {
  agentSettingsText,
  businessText,
  captionSetupText,
  motionSetupText,
  NO_AGENT_SETTINGS,
  savedLooksText,
  skillContent,
  toolSettingsOf,
  teamInstructionsText,
  type TeamAgentContent,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import { agentSkillValidator, toolSettingValidator } from "../tables/validators";
import { captionSetupOf } from "./captions";
import { PLAN_PREFIX, planModelId } from "./chatgptPlan";
import { getEdition } from "./edition";
import { teamLooksOf } from "./looks";
import { motionSetupOf } from "./motion";

/**
 * The models of the team's ChatGPT plan, as model choices, on a self-hosted copy where
 * someone signed in with ChatGPT (chatgptPlan.ts). None on the hosted edition.
 */
export function planModelOptions(
  settings: { chatgptPlan?: { models: { slug: string; name: string }[] } } | null | undefined,
): { id: string; name: string; note: string }[] {
  if (getEdition() === "hosted" || !settings?.chatgptPlan) return [];
  return settings.chatgptPlan.models.map((model) => ({
    id: planModelId(model.slug),
    name: `${model.name} (ChatGPT plan)`,
    note: "Runs on your ChatGPT plan and counts toward its usage limits.",
  }));
}

/** What `agentBrief` answers: the model, what the agent is told, and the team's skills. */
export const agentBriefValidator = v.object({
  model: v.union(v.string(), v.null()),
  text: v.union(v.string(), v.null()),
  // The team's own skills, from its published version (teamAgent.ts).
  skills: v.array(agentSkillValidator),
  // What each agent tool is set to (agentTools.ts), every tool listed.
  tools: v.record(v.string(), toolSettingValidator),
});

/**
 * The brief for a team's agent with `own` as the team's instructions and skills: the
 * published version on every ordinary turn, the draft or an earlier version while
 * someone tries it on the Agent page (teamAgent.tryBrief).
 */
export async function agentBriefWith(
  ctx: QueryCtx,
  organizationId: string,
  own: TeamAgentContent | null,
) {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  // Once a team publishes its own agent, its instructions take the place of the house
  // rules it started from.
  const saved = settings?.agent ?? NO_AGENT_SETTINGS;
  const agent = own ? { ...saved, houseRules: "" } : saved;
  const ownText = own ? teamInstructionsText(own.instructions) : undefined;
  // What caption steps do by themselves, so the agent leaves their look blank.
  const setup = await captionSetupOf(ctx, organizationId);
  const custom = setup.fixes.length + setup.styles.length + Object.keys(setup.byShape).length;
  const captions = custom > 0 ? captionSetupText(setup) : null;
  // The team's motion style, once it has picked one, so the agent can talk about it.
  const motion = settings?.motion
    ? motionSetupText(await motionSetupOf(ctx, organizationId))
    : null;
  // The team's saved looks, so the agent can put a video into one by name.
  const looks = savedLooksText(await teamLooksOf(ctx, organizationId));
  const text = [
    ownText,
    agentSettingsText(agent),
    businessText(settings?.business),
    captions,
    motion,
    looks,
  ]
    .filter(Boolean)
    .join("\n\n");
  // A blocked skill never reaches the agent, whatever version it sits in.
  const skills = (own?.skills ?? [])
    .filter((skill) => skill.check?.level !== "blocked")
    .map(skillContent);
  // A model of the team's ChatGPT plan only while the plan is there to run it.
  const model =
    agent.model?.startsWith(PLAN_PREFIX) &&
    !planModelOptions(settings).some((option) => option.id === agent.model)
      ? null
      : agent.model;
  // Tool settings apply at once, to ordinary turns and Try It alike.
  const teamAgent = await ctx.db
    .query("teamAgents")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return { model, text: text || null, skills, tools: toolSettingsOf(teamAgent?.tools) };
}
