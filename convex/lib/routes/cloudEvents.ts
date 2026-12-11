import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { settingsUrl as dropboxSettingsUrl } from "../dropboxApi";
import type { HttpRouter } from "convex/server";

export function cloudEventRoutes(http: HttpRouter): void {
  // Microsoft's change notices for watched OneDrives. When a watch is made, Microsoft first
  // checks the address by sending a token to say back as plain text.
  http.route({
    path: "/microsoft/events",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const validationToken = new URL(request.url).searchParams.get("validationToken");
      if (validationToken !== null) {
        return new Response(validationToken.slice(0, 1000), {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      const body = await request.text();
      if (body.length > 1_000_000) return new Response("Body too large", { status: 413 });
      const answer = await ctx.runAction(internal.microsoftEvents.takeEvent, { body });
      return new Response(null, { status: answer.status });
    }),
  });

  // Microsoft's change notices for OneDrives whose folders are watched for new files. When
  // a watch is made, Microsoft first checks the address by sending a token to say back.
  http.route({
    path: "/onedrive/events",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const validationToken = new URL(request.url).searchParams.get("validationToken");
      if (validationToken !== null) {
        return new Response(validationToken.slice(0, 1000), {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      const body = await request.text();
      if (body.length > 1_000_000) return new Response("Body too large", { status: 413 });
      const answer = await ctx.runAction(internal.oneDriveWatch.takeEvent, { body });
      return new Response(null, { status: answer.status });
    }),
  });

  // Dropbox sends people back here after they connect their Dropbox.
  http.route({
    path: "/dropbox/callback",
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const location =
        code && state
          ? await ctx.runAction(internal.dropboxLink.finishLink, { code, state })
          : dropboxSettingsUrl(
              url.searchParams.get("error") === "access_denied" ? "cancelled" : "refused",
            );
      return new Response(null, { status: 302, headers: { location } });
    }),
  });

  // Dropbox checks the notices address by asking it to say a challenge back.
  http.route({
    path: "/dropbox/events",
    method: "GET",
    handler: httpAction(async (_ctx, request) => {
      const challenge = new URL(request.url).searchParams.get("challenge") ?? "";
      return new Response(challenge.slice(0, 1000), {
        status: 200,
        headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" },
      });
    }),
  });

  // Dropbox's notices that files changed in connected accounts, signed with the app's secret.
  http.route({
    path: "/dropbox/events",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const body = await request.text();
      if (body.length > 1_000_000) return new Response("Body too large", { status: 413 });
      const answer = await ctx.runAction(internal.dropboxFolders.takeEvent, {
        body,
        signature: request.headers.get("x-dropbox-signature") ?? "",
      });
      return new Response(null, { status: answer.status });
    }),
  });
}
