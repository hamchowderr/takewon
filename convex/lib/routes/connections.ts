import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { settingsUrl } from "../../integrations/discord";
import { rolePageUrl } from "../../integrations/discordLinkedRole";
import { activityStorageHost, discordUserFromCode } from "../../integrations/discordActivity";
import { settingsUrl as googleMeetSettingsUrl } from "../googleMeetApp/app";
import { settingsUrl as googleDriveSettingsUrl } from "../../integrations/googleDrive";
import { DRIVE_STATE_PREFIX } from "../googleDrive";
import { settingsUrl as teamsSettingsUrl, TEAMS_STATE_PREFIX } from "../microsoftTeamsApp/app";
import {
  logRefusal,
  ONEDRIVE_STATE_PREFIX,
  settingsUrl as oneDriveSettingsUrl,
} from "../../integrations/oneDrive";
import { settingsUrl as zoomSettingsUrl } from "../zoomApp/app";
import { slackSettingsUrl } from "../slackApp";
import { settingsUrl as microsoftSettingsUrl } from "../microsoftGraph";
import type { HttpRouter } from "convex/server";
import { failedHow, signInReturn } from "./signInReturn";

export function connectionRoutes(http: HttpRouter): void {
  // The upload page as a Discord Activity (discordActivity.ts) reaches these through
  // Discord's proxy (/.proxy/actions/...): what it needs to start, then the key to the
  // person's open upload link once Discord has signed them in.
  http.route({
    path: "/discord/activity-config",
    method: "GET",
    handler: httpAction(async () => {
      const clientId = process.env.DISCORD_CLIENT_ID ?? null;
      return Response.json({ clientId, storageHost: activityStorageHost() });
    }),
  });

  http.route({
    path: "/discord/activity-key",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      let asked: { code?: unknown; channelId?: unknown };
      try {
        asked = (await request.json()) as typeof asked;
      } catch {
        return new Response("Bad JSON", { status: 400 });
      }
      if (typeof asked.code !== "string" || typeof asked.channelId !== "string") {
        return new Response("Missing code or channel", { status: 400 });
      }
      const discordUserId = await discordUserFromCode(asked.code);
      if (!discordUserId) {
        return Response.json({ message: "Discord did not sign you in. Close this and try again." });
      }
      const answer = await ctx.runMutation(internal.integrations.discordActivity.keyFor, {
        discordUserId,
        channelId: asked.channelId.slice(0, 40),
      });
      return Response.json(answer);
    }),
  });

  // Discord sends people back here after they add the bot to a server or link their own
  // account from Settings. The state is the one-time id Settings started the sign-in with.
  http.route({
    path: "/discord/callback",
    method: "GET",
    handler: signInReturn((ctx, code, state, url) => {
      const guildId = url.searchParams.get("guild_id");
      return ctx.runAction(internal.integrations.discord.finishLink, {
        code,
        state,
        ...(guildId ? { guildId } : {}),
      });
    }, settingsUrl),
  });

  // Discord sends people back here from the Linked Roles sign-in that /discord/linked-role
  // started (discordLinkedRole.ts). The state is the one-time id that page started it with.
  http.route({
    path: "/discord/role-callback",
    method: "GET",
    handler: signInReturn(
      (ctx, code, state) =>
        ctx.runAction(internal.integrations.discordLinkedRole.finish, { code, state }),
      rolePageUrl,
    ),
  });

  // Slack sends people back here after they add the dashboard's Slack app, or sign in
  // with Slack to link their account (slackOAuth.ts).
  http.route({
    path: "/slack/callback",
    method: "GET",
    handler: signInReturn(
      (ctx, code, state) => ctx.runAction(internal.integrations.slackOAuth.finish, { code, state }),
      slackSettingsUrl,
    ),
  });

  // Zoom sends people back here after they connect their Zoom account from Settings.
  http.route({
    path: "/zoom/callback",
    method: "GET",
    handler: signInReturn(
      (ctx, code, state) => ctx.runAction(internal.integrations.zoom.finishLink, { code, state }),
      zoomSettingsUrl,
    ),
  });

  // Zoom's events: finished cloud recordings, the app being removed, and Zoom checking the
  // address. Each is signed with the Zoom app's secret token (zoom.ts checks it). The
  // per-person app sends to /zoom/events, the whole-account app to /zoom/account-events.
  for (const [path, wholeAccount] of [
    ["/zoom/events", false],
    ["/zoom/account-events", true],
  ] as const) {
    http.route({
      path,
      method: "POST",
      handler: httpAction(async (ctx, request) => {
        const body = await request.text();
        if (body.length > 1_000_000) return new Response("Body too large", { status: 413 });
        const answer = await ctx.runAction(internal.integrations.zoom.takeEvent, {
          body,
          timestamp: request.headers.get("x-zm-request-timestamp") ?? "",
          signature: request.headers.get("x-zm-signature") ?? "",
          ...(wholeAccount ? { wholeAccount: true } : {}),
        });
        return answer.json
          ? Response.json(answer.json, { status: answer.status })
          : new Response(null, { status: answer.status });
      }),
    });
  }

  // Google sends people back here after they connect their Google account for Meet or Drive.
  http.route({
    path: "/google-meet/callback",
    method: "GET",
    handler: signInReturn(
      (ctx, code, state) =>
        // A Google Drive sign-in uses the same Google app and comes back here too.
        state.startsWith(DRIVE_STATE_PREFIX)
          ? ctx.runAction(internal.integrations.googleDrive.finishLink, {
              code,
              nonce: state.slice(DRIVE_STATE_PREFIX.length),
            })
          : ctx.runAction(internal.integrations.googleMeet.finishLink, { code, state }),
      (failed, url) =>
        url.searchParams.get("state")?.startsWith(DRIVE_STATE_PREFIX)
          ? googleDriveSettingsUrl(failed)
          : googleMeetSettingsUrl(failed),
    ),
  });

  // Microsoft sends people back here after they connect their Microsoft 365 account.
  http.route({
    path: "/microsoft/callback",
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      // Sign-ins started from the Teams and OneDrive settings pages come back here too.
      const forTeams = state?.startsWith(TEAMS_STATE_PREFIX) ?? false;
      const forOneDrive = state?.startsWith(ONEDRIVE_STATE_PREFIX) ?? false;
      const failed = failedHow(url);
      if (forOneDrive) {
        if (!code) {
          logRefusal(
            "sign-in",
            0,
            url.searchParams.get("error") ?? undefined,
            url.searchParams.get("error_description") ?? undefined,
          );
        }
        const location = code
          ? await ctx.runAction(internal.integrations.oneDrive.finishLink, {
              code,
              nonce: state!.slice(ONEDRIVE_STATE_PREFIX.length),
            })
          : oneDriveSettingsUrl(failed);
        return new Response(null, { status: 302, headers: { location } });
      }
      const location =
        code && state
          ? forTeams
            ? await ctx.runAction(internal.integrations.microsoftTeams.finishLink, {
                code,
                nonce: state.slice(TEAMS_STATE_PREFIX.length),
              })
            : await ctx.runAction(internal.integrations.microsoftLink.finishLink, { code, state })
          : forTeams
            ? teamsSettingsUrl(failed)
            : microsoftSettingsUrl(failed);
      return new Response(null, { status: 302, headers: { location } });
    }),
  });
}
