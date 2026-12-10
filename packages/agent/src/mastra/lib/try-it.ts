/**
 * # Trying the team's agent before it is published (the Agent page's Try It panel)
 *
 * A person tries the draft, or an earlier version, in a chat of its own: a Session whose
 * resource id is theirs with `#try` added, so its threads and memory never mix with
 * their real chats, and which always runs in the `try` mode (lib/agent-controller.ts).
 * That mode offers only the tools that look, the skill tools, and the tools that change
 * the team's draft, so nothing the agent would build is made while trying.
 *
 * The turn still runs as the person: `TURN_USER_KEY` is their own resource id, and
 * `TRY_KEY` says which version's instructions and skills the turn reads
 * (takewon/team-brief.ts).
 */

/** The request-context key for the version being tried: "draft", or a version number. */
export const TRY_KEY = "turn.trying";

export type Trying = "draft" | number;

const SUFFIX = "#try";

/** The resource id the try chat of a person runs under. */
export function tryResourceOf(resourceId: string): string {
  return resourceId.endsWith(SUFFIX) ? resourceId : `${resourceId}${SUFFIX}`;
}

/** The person's own resource id, for a try chat's or a real one's. */
export function realResourceOf(resourceId: string): string;
export function realResourceOf(resourceId: string | undefined): string | undefined;
export function realResourceOf(resourceId: string | undefined): string | undefined {
  return resourceId?.endsWith(SUFFIX) ? resourceId.slice(0, -SUFFIX.length) : resourceId;
}

/** What a request body's `try` field asks for, or undefined when it is not trying. */
export function parseTry(value: unknown): Trying | undefined {
  if (value === "draft") return "draft";
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  return undefined;
}

/** What the version being tried is, from a turn's request context. */
export function tryingOf(
  requestContext: { get(key: string): unknown } | undefined,
): Trying | undefined {
  return parseTry(requestContext?.get(TRY_KEY));
}

/** The tool that says what the agent would have made, in place of making it. */
export const WOULD_DO_TOOL = "would_do";

/** Try mode's extra instructions. */
export const TRY_MODE_INSTRUCTIONS = `You are being TRIED: a person on the team is chatting with this version of the agent before anyone else gets it. Answer and work exactly as you would for real, with the team's instructions and skills, but make nothing outside this chat: no automations, workflows, folders, runs, posts, schedules or files. Where you would make or change one, call ${WOULD_DO_TOOL} with what you would do and how, then carry on as if it were done. The tools that look are all here, so look things up for real.

You can also change the team's own skills while trying: when the person asks you to make, change or remove a skill, read the draft with team_agent_draft and save the whole skill with save_team_skill (or remove_team_skill). That only changes the draft; nobody gets it until an owner or admin publishes it on the Agent page.`;
