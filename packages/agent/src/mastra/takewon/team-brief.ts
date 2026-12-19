import { stableSection, TURN_USER_KEY, type TurnContextSection } from "../lib/turn-context";
import { tryingOf, type Trying } from "../lib/try-it";
import { dash, dashFor, NotConnected } from "./convex";

/**
 * The team's agent: the model it runs on, what it is told on every turn (house rules,
 * default platforms, the team's own instructions) and its own skills, from the version
 * the team published on the Agent page. Read as the person, through the dashboard's own
 * `teamSettings.agentBrief`, and kept for a short while so a turn of many steps asks once.
 *
 * A turn in the Try It panel (lib/try-it.ts) reads the draft, or the version being tried,
 * through `teamAgent.tryBrief` instead, kept only for a few seconds so a change to the
 * draft shows on the next message.
 */
/** A skill the team gave its agent, as the agent gets it. */
type TeamSkill = {
  name: string;
  description: string;
  instructions: string;
  references?: Array<{ path: string; content: string }>;
  invocable?: boolean;
};

export type TeamBrief = {
  model: string | null;
  text: string | null;
  skills?: TeamSkill[];
  /** What each tool is set to on the Agent page's Tools tab (takewon/tool-settings.ts). */
  tools?: Record<string, string>;
};

const FRESH_MS = 30_000;
const TRY_FRESH_MS = 3_000;
const briefs = new Map<string, { at: number; brief: TeamBrief }>();

export async function teamBriefFor(
  userId: string | undefined,
  trying?: Trying,
): Promise<TeamBrief | null> {
  if (!userId) return null;
  let found: ReturnType<typeof dashFor>;
  try {
    found = dashFor(userId);
  } catch (caught) {
    if (caught instanceof NotConnected) return null;
    throw caught;
  }
  const { client, session } = found;
  if (!session.organizationId) return null;
  const key = `${userId}:${session.organizationId}:${trying ?? "published"}`;
  const kept = briefs.get(key);
  const fresh = trying === undefined ? FRESH_MS : TRY_FRESH_MS;
  if (kept && Date.now() - kept.at < fresh) return kept.brief;
  try {
    const brief = (await (trying === undefined
      ? client.query(dash.team.teamSettings.agentBrief, { organizationId: session.organizationId })
      : client.query(dash.agent.teamAgent.tryBrief, {
          organizationId: session.organizationId,
          version: trying,
        }))) as TeamBrief;
    briefs.set(key, { at: Date.now(), brief });
    return brief;
  } catch {
    // Settings that cannot be read leave the agent as it is set up on the server.
    return kept?.brief ?? null;
  }
}

/** The model a turn should run on: the team's pick when the server allows it, else none. */
export async function teamModelFor(
  userId: string | undefined,
  allowed: ReadonlySet<string>,
): Promise<string | null> {
  const brief = await teamBriefFor(userId);
  return brief?.model && allowed.has(brief.model) ? brief.model : null;
}

type Context = { get(key: string): unknown } | undefined;

function userOf(requestContext: Context): string | undefined {
  const userId = requestContext?.get(TURN_USER_KEY);
  return typeof userId === "string" ? userId : undefined;
}

/** The team's house rules and default platforms, on every turn, cached apart from the date. */
export const teamSection: TurnContextSection = stableSection(async ({ requestContext }) => {
  const brief = await teamBriefFor(userOf(requestContext), tryingOf(requestContext));
  return brief?.text ?? undefined;
});

/** The team's own skills for the person whose turn it is: published, or the one being tried. */
export async function teamSkillsFor(
  userId: string | undefined,
  trying?: Trying,
): Promise<TeamSkill[]> {
  return (await teamBriefFor(userId, trying))?.skills ?? [];
}

/** For tests. */
export function forgetTeamBriefs(): void {
  briefs.clear();
}
