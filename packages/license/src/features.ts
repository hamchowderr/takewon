/**
 * What each self-hosted edition includes. One list, shared by the Convex backend, the web
 * app, the desktop app and the licensing service, so gates, the Plan page and licence keys
 * never each invent their own. A licence key carries its own feature list, so these sets
 * can change without a new key format.
 *
 * Paid features live in `.paid.` files under the Takewon License (LICENSE_PAID.md). Every
 * editing step, webhooks and MCP stay free in every edition, and Community has no user limit.
 */

/** Features a paid licence key (or a hosted plan) unlocks. */
export const PAID_FEATURES = ["sharing", "team_projects", "approvals", "client_review"] as const;

/** Extras a free registration key unlocks: things that cost nothing to run. */
export const REGISTERED_FEATURES = ["automation_folders", "run_history_search"] as const;

export const FEATURES = [...REGISTERED_FEATURES, ...PAID_FEATURES] as const;
export type Feature = (typeof FEATURES)[number];

export const EDITIONS = ["community", "registered", "paid"] as const;
export type Edition = (typeof EDITIONS)[number];

/** Numbers each edition allows. -1 means no limit. */
export type Quotas = {
  /** People who can sign in to the copy. */
  users: number;
  /** Members in one team, the owner included. */
  membersPerTeam: number;
  /** Teams one person can belong to. */
  teamsPerUser: number;
};

export const UNLIMITED = -1;

export const EDITION_FEATURES: Record<Edition, readonly Feature[]> = {
  community: [],
  registered: [...REGISTERED_FEATURES],
  paid: [...REGISTERED_FEATURES, ...PAID_FEATURES],
};

export const EDITION_QUOTAS: Record<Edition, Quotas> = {
  // Any number of people can use a free copy, each in a team of their own.
  community: { users: UNLIMITED, membersPerTeam: 1, teamsPerUser: 1 },
  registered: { users: UNLIMITED, membersPerTeam: 1, teamsPerUser: 1 },
  paid: { users: UNLIMITED, membersPerTeam: UNLIMITED, teamsPerUser: UNLIMITED },
};

export const FEATURE_LABELS: Record<Feature, string> = {
  automation_folders: "Automation Folders",
  run_history_search: "Run History Search",
  sharing: "Team Members And Sharing",
  team_projects: "More Than One Team",
  approvals: "Approvals",
  client_review: "Client Review",
};

export function isFeature(name: string): name is Feature {
  return (FEATURES as readonly string[]).includes(name);
}

export function editionHas(edition: Edition, feature: Feature): boolean {
  return EDITION_FEATURES[edition].includes(feature);
}

export function isPaidFeature(feature: Feature): boolean {
  return (PAID_FEATURES as readonly Feature[]).includes(feature);
}

/** True when `used` is still inside `limit` (-1 is no limit). */
export function withinQuota(limit: number, used: number): boolean {
  return limit === UNLIMITED || used < limit;
}
