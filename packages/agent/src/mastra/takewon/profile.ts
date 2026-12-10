import type { ChatFeatures } from "../lib/features";

/**
 * What this agent server has switched on, for Settings → Agent in the dashboard: the page
 * that tells a team what its agent can and can't do. Read from the same resolved switches
 * the agent itself is built from (lib/features.ts), so the page never claims a piece the
 * agent does not have. Names only: no keys, addresses or instructions.
 */
export type AgentProfile = {
  /** The model a team on "Default" gets (CHAT_MODEL). */
  defaultModel: string;
  /** Firecrawl search and scrape. */
  webSearch: boolean;
  /** A browser it can open pages in, or false. */
  browser: "viewer" | "firecrawl" | false;
  /** The specialists it can hand part of a job to, by the names the page shows. */
  helpers: string[];
  /** It can make pictures. */
  pictures: boolean;
  /** Knowledge: the Takewon guide and the team's own pages. */
  knowledge: boolean;
  /** It can hand a long job to a thread of its own and keep chatting. */
  threads: boolean;
  /** It can run commands and code in its own workspace. */
  sandbox: boolean;
  /** Mastra Studio answers at /studio on this server (AGENT_STUDIO). */
  studio: boolean;
  /** Takewon's own skills, the same for every team (packages/agent/skills), for the Agent page. */
  builtInSkills: Array<{ name: string; description: string }>;
};

const HELPER_NAMES: Record<keyof ChatFeatures["subagents"], string> = {
  research: "Research",
  writer: "Writer",
  review: "Review",
  code: "Code",
  data: "Data",
};

export function agentProfile(
  features: ChatFeatures,
  {
    defaultModel,
    studio,
    builtInSkills = [],
  }: {
    defaultModel: string;
    studio: boolean;
    builtInSkills?: Array<{ name: string; description: string }>;
  },
): AgentProfile {
  const helpers = (Object.keys(HELPER_NAMES) as (keyof ChatFeatures["subagents"])[])
    .filter((name) => features.subagents[name])
    .map((name) => HELPER_NAMES[name]);
  return {
    defaultModel,
    webSearch: features.firecrawl,
    browser:
      features.browser === "viewer" || features.browser === "firecrawl" ? features.browser : false,
    helpers,
    pictures: features.generateImage,
    knowledge: features.knowledge,
    threads: features.workThreads,
    sandbox: features.sandbox,
    studio,
    builtInSkills,
  };
}
