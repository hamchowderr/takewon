import { v } from "convex/values";

import { internalMutation, internalQuery } from "../_generated/server";
import { storageConnection } from "../lib/bucket";
import { CHAT_UPLOAD_MINUTES, newToken, sha256Hex } from "../review/chatUploads";

/**
 * # The upload page as a Discord Activity
 *
 * In Discord the upload page can open inside Discord, as an Activity, instead of in a
 * browser. An Activity runs at <app id>.discordsays.com and may only reach the addresses
 * set as URL mappings in the Discord Developer Portal, through Discord's proxy:
 *
 *   /              the dashboard (SITE_URL)
 *   /convex        the Convex deployment
 *   /actions       its HTTP actions
 *   /storage       DISCORD_ACTIVITY_STORAGE_HOST, the bucket's host
 *
 * So only teams whose files go to that bucket get the Activity (on the hosted edition, the
 * teams on the hosted storage). Everyone else, and anyone who'd rather, gets the browser
 * link, which is always posted too.
 *
 * The Activity does not know the upload link it was opened for. It signs the person in
 * with Discord (identify only), and the dashboard finds their newest open upload link in
 * that channel and gives the Activity a fresh key for it.
 */

/** The bucket host mapped as /storage in the Developer Portal, or null when not set up. */
export function activityStorageHost(): string | null {
  const host = (process.env.DISCORD_ACTIVITY_STORAGE_HOST ?? "").trim().toLowerCase();
  return host || null;
}

/**
 * Whether a team's storage is the one the Activity can reach: its signed links go to the
 * mapped host, either the endpoint itself (path-style) or <bucket>.<endpoint>.
 */
export function reachableFromActivity(
  storage: { endpoint?: string | null; bucket?: string } | null | undefined,
): boolean {
  const host = activityStorageHost();
  if (!host || !storage?.endpoint || !process.env.DISCORD_CLIENT_ID) return false;
  try {
    const endpointHost = new URL(storage.endpoint).host.toLowerCase();
    const bucket = (storage.bucket ?? "").toLowerCase();
    return host === endpointHost || (!!bucket && host === `${bucket}.${endpointHost}`);
  } catch {
    return false;
  }
}

/** Whether the upload page for this team opens as an Activity in Discord. */
export const usesActivity = internalQuery({
  args: { organizationId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const connection = await storageConnection(ctx, args.organizationId);
    return reachableFromActivity(connection?.storage);
  },
});

/** The Discord channel or thread a Chat SDK thread id names (its last two parts). */
function discordPlacesOf(chatRef: string | undefined): string[] {
  const parts = (chatRef ?? "").split(":");
  return parts[0] === "discord" ? parts.slice(2).filter(Boolean) : [];
}

/**
 * A fresh key to the newest open upload link of the Discord user in this channel, for the
 * Activity. The link itself (its team, person, chat and hour) stays as it was.
 */
export const keyFor = internalMutation({
  args: { discordUserId: v.string(), channelId: v.string() },
  returns: v.union(v.object({ token: v.string() }), v.object({ message: v.string() })),
  handler: async (ctx, args) => {
    const people = await ctx.db
      .query("discordPeople")
      .withIndex("by_discord_user", (q) => q.eq("discordUserId", args.discordUserId))
      .take(20);
    if (people.length === 0) {
      return {
        message:
          "Link your Discord in takewon first (Settings, Discord), then ask the agent for an upload page again.",
      };
    }
    const now = Date.now();
    let newest = null;
    for (const person of people) {
      const links = await ctx.db
        .query("chatUploadLinks")
        .withIndex("by_member", (q) =>
          q.eq("organizationId", person.organizationId).eq("userId", person.userId),
        )
        .order("desc")
        .take(20);
      const open = links.find(
        (link) =>
          link.app === "discord" &&
          link.expiresAt > now &&
          discordPlacesOf(link.chatRef).includes(args.channelId),
      );
      if (open && (!newest || open.createdAt > newest.createdAt)) newest = open;
    }
    if (!newest) {
      return {
        message: `There is no open upload page for you in this channel. Ask the agent for one; each works for ${CHAT_UPLOAD_MINUTES} minutes.`,
      };
    }
    const token = newToken();
    const { _id, _creationTime, ...link } = newest;
    await ctx.db.insert("chatUploadLinks", {
      ...link,
      tokenHash: await sha256Hex(token),
      uploadIds: [],
    });
    return { token };
  },
});

/** Discord's answers, at DISCORD_API_URL in tests. */
function discordApi(): string {
  return (process.env.DISCORD_API_URL ?? "https://discord.com/api/v10").replace(/\/+$/, "");
}

/** Who signed in to the Activity: their Discord user id, from the code Discord gave it. */
export async function discordUserFromCode(code: string): Promise<string | null> {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret || !code) return null;
  try {
    const exchanged = await fetch(`${discordApi()}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!exchanged.ok) return null;
    const { access_token: accessToken } = (await exchanged.json()) as { access_token?: string };
    if (!accessToken) return null;
    const me = await fetch(`${discordApi()}/users/@me`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!me.ok) return null;
    const { id } = (await me.json()) as { id?: string };
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}
