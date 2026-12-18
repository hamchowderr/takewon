import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx, type QueryCtx } from "../../_generated/server";
import { cleanPageUrl } from "../pageRecording";
import { signAgentToken } from "../../agent/reviewAgent";
import { fail, SIGN_IN_TIMEOUT_MS, NOT_SET_UP } from "./common";

export const signInView = v.object({
  _id: v.id("recordingSignIns"),
  name: v.string(),
  url: v.string(),
  status: v.union(v.literal("signing_in"), v.literal("saved")),
  savedAt: v.union(v.null(), v.number()),
  /** Whether it is the person's own (only they may change, share or remove it). */
  mine: v.boolean(),
  shared: v.boolean(),
});

/** Whether a person may record with a sign-in: their own, or one shared with the team. */
export const canUseSignIn = (signIn: Doc<"recordingSignIns">, userId: string) =>
  signIn.createdBy === userId || signIn.shared === true;

export async function teamSignIns(ctx: QueryCtx, organizationId: string) {
  return await ctx.db
    .query("recordingSignIns")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(500);
}

export async function askAgent(
  path: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const agentUrl = process.env.AGENT_URL;
  const secret = process.env.MASTRA_JWT_SECRET;
  if (!agentUrl || !secret) return fail("not_set_up", NOT_SET_UP);
  let response: Response;
  try {
    response = await fetch(new URL(path, agentUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(secret, userId)}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS),
    });
  } catch {
    return fail("unreachable", "The agent could not be reached. Try again in a moment.");
  }
  const answer = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!response.ok) {
    return fail(
      "agent",
      typeof answer.error === "string" ? answer.error : "The agent could not open a browser.",
    );
  }
  return answer;
}

export const startSignInArgs = {
  organizationId: v.string(),
  name: v.optional(v.string()),
  url: v.optional(v.string()),
  signInId: v.optional(v.id("recordingSignIns")),
  /** A team account everyone on the team may record with. Left out: theirs alone. */
  shared: v.optional(v.boolean()),
};

export async function startSiteSignIn(
  ctx: ActionCtx,
  args: ObjectType<typeof startSignInArgs>,
): Promise<{ signInId: Id<"recordingSignIns">; liveViewUrl: string }> {
  let signInId = args.signInId;
  let profile: string;
  let url: string;
  if (signInId) {
    const found = await ctx.runQuery(internal.library.pageRecordings.signInFor, { signInId });
    if (!found || found.signIn.organizationId !== args.organizationId) {
      return fail("not_found", "That saved sign-in is gone.");
    }
    profile = found.signIn.profile;
    url = found.signIn.url;
  } else {
    const made = await ctx.runMutation(internal.library.pageRecordings.addSignIn, {
      organizationId: args.organizationId,
      name: args.name ?? "",
      url: args.url ?? "",
      shared: args.shared,
    });
    signInId = made.signInId;
    profile = made.profile;
    url = cleanPageUrl(args.url ?? "")!;
  }
  const found = await ctx.runQuery(internal.library.pageRecordings.signInFor, { signInId });
  let opened: { sessionId: string; liveViewUrl: string };
  try {
    const answer = await askAgent("/takewon/sign-in/start", found!.userId, {
      organizationId: args.organizationId,
      profile,
      url,
    });
    if (typeof answer.sessionId !== "string" || typeof answer.liveViewUrl !== "string") {
      return fail("agent", "The agent could not open a browser to sign in with.");
    }
    opened = { sessionId: answer.sessionId, liveViewUrl: answer.liveViewUrl };
  } catch (caught) {
    // A new sign-in that never opened is not kept, so the same name can be tried again.
    if (!args.signInId)
      await ctx.runMutation(internal.library.pageRecordings.dropSignIn, { signInId });
    throw caught;
  }
  await ctx.runMutation(internal.library.pageRecordings.signInStarted, {
    signInId,
    sessionId: opened.sessionId,
  });
  return { signInId, liveViewUrl: opened.liveViewUrl };
}
