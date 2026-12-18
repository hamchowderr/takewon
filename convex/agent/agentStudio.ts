import { v } from "convex/values";
import { query } from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { getEdition } from "../lib/edition";
import { isOperator } from "../lib/operator";

/** Studio's page on the agent server (packages/agent lib/public-pages.ts STUDIO_BASE). */
export function studioAddress(agentUrl: string | undefined): string | null {
  const base = agentUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/studio` : null;
}

/**
 * Who may open Mastra Studio for this copy's agent, from Settings → Agent. Studio sees and
 * changes the agent for every team on the server (its instructions, tools, traces and
 * memory), so it is for whoever runs the copy: a team owner or admin on a self-hosted
 * copy, and the operator (OPERATOR_EMAILS) on any copy. Never a hosted customer.
 *
 * The dashboard's /api/agent-studio asks this before it signs a Studio token, so hiding
 * the button is not the only guard.
 */
export const access = query({
  args: { organizationId: v.string() },
  returns: v.object({
    edition: v.union(v.literal("hosted"), v.literal("self-hosted")),
    canOpen: v.boolean(),
    address: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const edition = getEdition();
    const canOpen =
      (await isOperator(ctx)) || (edition === "self-hosted" && MANAGER_ROLES.includes(role));
    return {
      edition,
      canOpen,
      // Only those who may open it are told where it is.
      address: canOpen ? studioAddress(process.env.AGENT_URL) : null,
    };
  },
});
