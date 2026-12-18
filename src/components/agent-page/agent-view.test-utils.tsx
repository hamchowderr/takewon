import { api } from "@convex/_generated/api";
import type { SkillCheck, TeamSkill } from "@takewon/automation-core";
import { vi } from "vitest";

import type { AgentProfile } from "@/components/settings/agent-profile";
import { answerQuery, resetConvex } from "@/test/convex";

/** The team's agent, its skills and its knowledge, shared by the Agent page's tests. */
export const PASSED: SkillCheck = {
  level: "passed",
  score: 4,
  findings: [{ severity: "ok", title: "No scripts", detail: "It brings no scripts." }],
  checkers: ["takewon"],
  fingerprint: "f",
  at: Date.UTC(2026, 10, 28),
};

export const HOOKS: TeamSkill = {
  name: "hook-ideas",
  description: "Use when someone wants hooks for a clip.",
  instructions: "Write three hooks, each under ten words.",
  source: { kind: "chat", byName: "Jordan Lee", at: Date.UTC(2026, 10, 28) },
  check: PASSED,
};

const CAPTIONS: TeamSkill = {
  name: "caption-style",
  description: "Use for captions.",
  instructions: "Two lines at most.",
  source: {
    kind: "library",
    byName: "Jordan Lee",
    at: Date.UTC(2026, 10, 27),
    repo: "acme/skills",
    skillId: "caption-style",
  },
  check: PASSED,
};

export const AGENT = {
  canEdit: true,
  published: 2,
  content: { instructions: "Clips no longer than 45 seconds.", skills: [HOOKS, CAPTIONS] },
  skills: [
    { name: "hook-ideas", change: "new" as const, checking: false },
    { name: "caption-style", change: null, checking: false },
  ],
  removed: [],
  hasDraft: true,
  draftAt: Date.UTC(2026, 10, 29),
  blocker: null,
  scanner: false,
  versions: [
    {
      number: 2,
      note: "Shorter clips",
      byName: "Jordan Lee",
      at: Date.UTC(2026, 10, 28),
      skills: 1,
    },
    { number: 1, note: null, byName: "Jordan Lee", at: Date.UTC(2026, 10, 27), skills: 0 },
  ],
};

// The hosted agent server: no sandbox, no browser.
export const HOSTED_PROFILE: AgentProfile = {
  defaultModel: "anthropic/claude-sonnet-5-5",
  webSearch: true,
  browser: false,
  helpers: ["Writer", "Review"],
  knowledge: true,
  threads: true,
  sandbox: false,
  studio: false,
  builtInSkills: [{ name: "captions", description: "Captions a video in the team's look." }],
};

const KNOWLEDGE = {
  team: [
    {
      path: "team/titles.md",
      name: "How we write titles",
      description: null,
      addedBy: "user_1",
      updatedAt: Date.UTC(2026, 10, 20),
    },
  ],
  clients: [{ clientId: "client_1", pages: 2, hasBrief: true }],
};

export function serve({
  profile = HOSTED_PROFILE as AgentProfile | null,
  knowledge = KNOWLEDGE as typeof KNOWLEDGE | null,
} = {}) {
  const fetched = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/agent-profile")) {
      return profile ? Response.json(profile) : new Response("down", { status: 502 });
    }
    if (url.startsWith("/api/agent-knowledge")) {
      if (init?.method === "POST") return Response.json({ path: "team/music.md" });
      return knowledge ? Response.json(knowledge) : new Response("down", { status: 502 });
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

export function hosted() {
  answerQuery(api.agent.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
}

/** What every Agent page test starts from: the team's agent, members and clients. */
export function setUpAgentPage() {
  resetConvex();
  window.history.replaceState(null, "", "/agent");
  answerQuery(api.agent.teamAgent.get, AGENT);
  answerQuery(api.team.teams.members, [{ userId: "user_1", name: "Jordan Lee" }]);
  answerQuery(api.team.clients.list, [{ _id: "client_1", name: "Harbour Bakery" }]);
}
