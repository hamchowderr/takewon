import type { Doc } from "../../_generated/dataModel";
import { type QueryCtx } from "../../_generated/server";

/** An access token with less than this left is renewed before it is used. */
export const RENEW_MS = 5 * 60 * 1000;
/** Zoom's download token is good for a day; past this, the account's sign-in is used. */
export const DOWNLOAD_TOKEN_MS = 23 * 60 * 60 * 1000;
/** How far back "Bring in a past recording" looks. */
export const PAST_DAYS = 30;

/** What the dashboard asks Zoom for: who you are, your recordings, and recording events. */
export const ZOOM_SCOPES = [
  "user:read:user",
  "cloud_recording:read:list_user_recordings",
  "cloud_recording:read:recording",
];

/**
 * What the whole-account app asks Zoom for: the admin, the account's users, and each host's
 * recordings. Zoom has no one-call list of a whole account's recordings outside master
 * (reseller) accounts, so past recordings are listed host by host.
 */
export const ZOOM_ACCOUNT_SCOPES = [
  "user:read:user:admin",
  "user:read:list_users:admin",
  "cloud_recording:read:list_user_recordings:admin",
  "cloud_recording:read:recording:admin",
];

/** How many of an account's hosts are asked for their recordings at once. */
export const HOSTS_AT_ONCE = 5;

/** One of the dashboard's two Zoom apps: per person, or the whole account. */
interface ZoomApp {
  clientId: string;
  clientSecret: string;
  webhookSecret: string;
}

export function appFor(wholeAccount: boolean | undefined): ZoomApp {
  const prefix = wholeAccount ? "ZOOM_ACCOUNT_" : "ZOOM_";
  return {
    clientId: process.env[`${prefix}CLIENT_ID`] ?? "",
    clientSecret: process.env[`${prefix}CLIENT_SECRET`] ?? "",
    webhookSecret: process.env[`${prefix}WEBHOOK_SECRET`] ?? "",
  };
}

export function oauthBase(): string {
  return (process.env.ZOOM_OAUTH_URL ?? "https://zoom.us").replace(/\/+$/, "");
}

export function apiBase(): string {
  return (process.env.ZOOM_API_URL ?? "https://api.zoom.us/v2").replace(/\/+$/, "");
}

export function site(): string {
  return (process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** Where Zoom sends people back to after they sign in. */
export function redirectUri(): string {
  return `${site()}/zoom/callback`;
}

/** Where Zoom sends its events: each app has its own address. */
export function eventsUrl(wholeAccount = false): string {
  return `${site()}/zoom/${wholeAccount ? "account-events" : "events"}`;
}

/** Whether this dashboard has that Zoom app set up. */
export function ready(wholeAccount = false): boolean {
  const app = appFor(wholeAccount);
  return Boolean(app.clientId && app.clientSecret && app.webhookSecret);
}

/** Back to Settings, saying how the Zoom sign-in went. */
export function settingsUrl(result: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/integrations/zoom?zoom=${encodeURIComponent(result)}`;
}

export function basicAuth(wholeAccount?: boolean): string {
  const app = appFor(wholeAccount);
  return `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`;
}

export type Connection = Doc<"zoomConnections">;

/** A member's own Zoom on a team (not a whole account they connected). */
export async function personalOf(
  ctx: { db: QueryCtx["db"] },
  organizationId: string,
  userId: string,
): Promise<Connection | null> {
  const rows = await ctx.db
    .query("zoomConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .take(10);
  return rows.find((one) => !one.wholeAccount) ?? null;
}

/** The whole Zoom account connected to a team, if any. */
export async function wholeOf(
  ctx: { db: QueryCtx["db"] },
  organizationId: string,
): Promise<Connection | null> {
  const rows = await ctx.db
    .query("zoomConnections")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(100);
  return rows.find((one) => one.wholeAccount) ?? null;
}
