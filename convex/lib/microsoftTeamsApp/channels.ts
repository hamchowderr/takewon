import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { botLogin } from "./app";

/** A token for the dashboard's bot to post with. Null when it is not set up or refused. */
export async function botToken(): Promise<string | null> {
  const appId = process.env.TEAMS_APP_ID;
  const password = process.env.TEAMS_APP_PASSWORD;
  if (!appId || !password) return null;
  const tenant = process.env.TEAMS_APP_TENANT_ID || "botframework.com";
  const response = await fetch(`${botLogin()}/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: appId,
      client_secret: password,
      scope: "https://api.botframework.com/.default",
    }).toString(),
  });
  if (!response.ok) return null;
  const token = (await response.json()) as { access_token?: string };
  return token.access_token ?? null;
}

export type TeamsChannel = {
  id: string;
  name: string;
  teamName: string;
};

/** Every channel of the Teams teams the bot was seen in, with where to post to each. */
type FoundChannel = TeamsChannel & {
  serviceUrl: string;
  teamRowId: Id<"teamsTeams">;
  /** True when Teams was just asked for the team's name. */
  named: boolean;
};

export async function channelsOf(seen: Doc<"teamsTeams">[]): Promise<FoundChannel[] | null> {
  const token = await botToken();
  if (!token) return null;
  const found: FoundChannel[] = [];
  for (const team of seen) {
    const base = team.serviceUrl.replace(/\/+$/, "");
    // Teams leaves the team's name out of most messages, so ask Teams for it when missing.
    // "Team" is what older copies stored in its place.
    let teamName = team.teamName;
    let named = false;
    if (!teamName || teamName === "Team") {
      const about = await fetch(`${base}/v3/teams/${encodeURIComponent(team.teamId)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const name = about.ok ? ((await about.json()) as { name?: string | null }).name : null;
      if (name) {
        teamName = name;
        named = true;
      }
    }
    const response = await fetch(
      `${base}/v3/teams/${encodeURIComponent(team.teamId)}/conversations`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!response.ok) continue;
    const body = (await response.json()) as {
      conversations?: { id?: string; name?: string | null }[];
    };
    for (const channel of body.conversations ?? []) {
      if (!channel.id) continue;
      found.push({
        id: channel.id,
        // Teams leaves the General channel unnamed.
        name: channel.name || "General",
        teamName,
        serviceUrl: team.serviceUrl,
        teamRowId: team._id,
        named,
      });
    }
  }
  return found;
}

/** Saves the team names Teams gave back, so Settings and later lists show them. */
export async function keepTeamNames(ctx: ActionCtx, found: FoundChannel[] | null) {
  const named = new Map<Id<"teamsTeams">, string>();
  for (const one of found ?? []) if (one.named) named.set(one.teamRowId, one.teamName);
  for (const [id, teamName] of named) {
    await ctx.runMutation(internal.integrations.microsoftTeams.nameTeam, { id, teamName });
  }
}

export const outcome = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), detail: v.string() }),
);
