import { ConvexError, v } from "convex/values";
import { components } from "../_generated/api";
import {
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "../_generated/server";
import { type Caller, getCaller } from "../lib/caller";
import { callerIsOperator, operatorEmails } from "../lib/operator";
import { checkKey, gatesOn, keyPlan, planFor, storedKey } from "../lib/plan";

/**
 * The licence key of this copy, for the Plan page. Whoever runs the copy pastes the key
 * there, as n8n's owner does under Settings, Plan & Usage. That is the people in
 * OPERATOR_EMAILS when it is set, otherwise the first account on the copy.
 */

/** Whether this person may change the copy's licence key. */
export async function ownsCopy(ctx: QueryCtx | MutationCtx, caller: Caller): Promise<boolean> {
  if (operatorEmails().length > 0) return callerIsOperator(caller);
  const first = await ctx.runQuery(components.betterAuth.members.firstAccount, {});
  return first === caller._id;
}

async function requireCopyOwner(ctx: MutationCtx): Promise<Caller> {
  const caller = await getCaller(ctx);
  if (!caller) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
  if (!(await ownsCopy(ctx, caller))) {
    throw new ConvexError({
      code: "forbidden",
      message: "Only the person who runs this copy of takewon can change its licence key.",
    });
  }
  return caller;
}

/** The plan this copy runs on, for anyone signed in. The key's holder only for its owner. */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const caller = await getCaller(ctx);
    if (!caller) return null;
    const canChange = await ownsCopy(ctx, caller);
    const plan = await planFor(ctx);
    const key = await keyPlan(ctx);
    return {
      // Off on the hosted edition: every feature is on whatever the key says.
      gates: gatesOn(),
      edition: plan.edition,
      features: plan.features,
      quotas: plan.quotas,
      // This version came out after the key's updates ended: the key's paid features are
      // off in it, and these are the ones.
      updatesEnded: plan.updatesEnded,
      lockedByUpdates: plan.lockedByUpdates,
      key: {
        source: key.keySource,
        edition: key.keySource && !key.keyProblem ? key.edition : null,
        updatesUntil: key.updatesUntil,
        holder: canChange ? key.holder : null,
        problem: canChange ? key.keyProblem : null,
      },
      canChange,
    };
  },
});

/** Saves a pasted key, once it checks out. A key that doesn't is refused with why. */
export const setKey = mutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireCopyOwner(ctx);
    const key = args.key.trim();
    const check = checkKey(key);
    if (!check.ok) throw new ConvexError({ code: "invalid_key", message: check.message });
    const row = { key, setBy: caller._id, setAt: Date.now() };
    const existing = await storedKey(ctx);
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("licenceKey", row);
    return { edition: check.licence.edition };
  },
});

/** Removes the pasted key. The copy then uses TAKEWON_LICENSE_KEY, or runs as Community. */
export const removeKey = mutation({
  args: {},
  handler: async (ctx) => {
    await requireCopyOwner(ctx);
    const existing = await storedKey(ctx);
    if (existing) await ctx.db.delete(existing._id);
  },
});

/** The plan, for callers without a database handle (Better Auth's hooks in an action). */
export const planForGates = internalQuery({
  args: {},
  handler: async (ctx) => await planFor(ctx),
});
