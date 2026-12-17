import { defineTable } from "convex/server";
import { v } from "convex/values";
import { teamAgentContentValidator, toolSettingValidator } from "./validators";

export const agentTables = {
  // A team's own agent (Settings > Agent > Instructions And Skills): the draft being
  // edited and which numbered version is published. The versions themselves are below.
  teamAgents: defineTable({
    organizationId: v.string(),
    // The number of the version the agent uses; left out until the first publish.
    published: v.optional(v.number()),
    // The highest version number given out so far.
    latest: v.number(),
    // Changes not published yet; left out when there are none.
    draft: v.optional(teamAgentContentValidator),
    draftBy: v.optional(v.string()),
    draftAt: v.optional(v.number()),
    // What each of the agent's tools is set to on the Agent page's Tools tab, by tool id
    // (automation-core agent-tool-settings.ts). Applies at once, outside the versions.
    tools: v.optional(v.record(v.string(), toolSettingValidator)),
  }).index("by_organization", ["organizationId"]),

  // Every version a team published, kept so any of them can be put back.
  teamAgentVersions: defineTable({
    organizationId: v.string(),
    number: v.number(),
    content: teamAgentContentValidator,
    note: v.optional(v.string()),
    by: v.string(),
    byName: v.string(),
    at: v.number(),
  }).index("by_organization_number", ["organizationId", "number"]),

  // Per-team settings. A team without a row uses the defaults.
  // Sign-ins with ChatGPT started from Settings and not finished yet (chatgptPlan.ts). The
  // PKCE verifier is kept encrypted until the person pastes back the address they land on.
  chatgptSignIns: defineTable({
    organizationId: v.string(),
    state: v.string(),
    nonce: v.string(),
    verifierCipher: v.string(),
    hostId: v.string(),
    clientId: v.union(v.string(), v.null()),
    startedBy: v.string(),
    expiresAt: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_organization", ["organizationId"]),
  // A saved automation: what starts it, and the steps it runs.
  // Sticky notes on an automation's canvas, for the team. Not part of its versions: they
  // explain the automation and never change what it does, so they save as they are typed.
  // When an AI agent connection (a Better Auth OAuth consent, convex/oauth.ts) was last
  // used, for Settings. Noted at most once a minute.
  agentConnectionUse: defineTable({
    consentId: v.string(),
    lastUsedAt: v.number(),
  }).index("by_consent", ["consentId"]),

  // Whether the agent server (AGENT_URL) answered its last check, every 5 minutes
  // (convex/agentHealth.ts). One row; shown in Platform Admin, Agent Server.
  agentHealth: defineTable({
    address: v.union(v.null(), v.string()),
    status: v.union(
      v.literal("not_set_up"),
      v.literal("answering"),
      v.literal("checking_again"),
      v.literal("unreachable"),
    ),
    checkedAt: v.number(),
    // Checks in a row that failed at this address.
    failures: v.number(),
    reason: v.union(v.null(), v.string()),
    lastAnsweredAt: v.union(v.null(), v.number()),
    downSince: v.union(v.null(), v.number()),
    // When the operator was emailed that it went down; cleared once it answers again.
    alertedAt: v.union(v.null(), v.number()),
  }),
};
