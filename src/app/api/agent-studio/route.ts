import { api } from "@convex/_generated/api";

import { fetchAuthQuery, getToken } from "@/lib/auth-server";
import { studioLink } from "@/lib/agent-studio";

/**
 * Opens Mastra Studio for this copy's agent, signed in: Settings → Agent links here with the
 * team. Convex decides who may (agentStudio.access: owners and admins on a self-hosted copy,
 * the operator on any), then this signs a token for the agent server and hands it to Studio
 * in the address, which Studio keeps in memory only and takes out of the address bar.
 */
export async function GET(request: Request) {
  const back = (problem: string) =>
    Response.redirect(new URL(`/settings/agent?tab=studio&studio=${problem}`, request.url), 303);

  const team = new URL(request.url).searchParams.get("team");
  if (!team) return back("no-team");
  const token = await getToken().catch(() => undefined);
  const userId = token ? subjectOf(token) : null;
  if (!userId) return Response.redirect(new URL("/sign-in", request.url), 303);

  let access: { canOpen: boolean; address: string | null };
  try {
    access = await fetchAuthQuery(api.agentStudio.access, { organizationId: team });
  } catch {
    return back("not-allowed");
  }
  const link = studioLink({
    canOpen: access.canOpen,
    address: access.address,
    secret: process.env.MASTRA_JWT_SECRET,
    userId,
  });
  if ("problem" in link) return back(link.problem);
  return Response.redirect(link.url, 303);
}

/** The `sub` of the Convex token: who is signed in. Convex has just checked the token. */
function subjectOf(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}
