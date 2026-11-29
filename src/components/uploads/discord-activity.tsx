"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import { useEffect, useMemo, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";

import { ChatUploadPage } from "./chat-upload-page";

/**
 * # The upload page inside Discord
 *
 * Discord shows this page as Takewon's Activity when someone presses "Choose files" on
 * the upload message. An Activity runs at <app id>.discordsays.com and may only reach the
 * addresses mapped in the Developer Portal, through Discord's proxy (`/.proxy/<prefix>`):
 * the Convex deployment as /convex, its HTTP actions as /convex-site, and the bucket as
 * /storage. So the page talks to Convex through the proxy, sends the files' parts through
 * it, and asks Discord who the person is (identify only) to get the key to their upload
 * link in this channel. The rest is the same upload page as in the browser.
 */

type Sdk = {
  channelId: string | null;
  ready: () => Promise<void>;
  commands: {
    authorize: (args: {
      client_id: string;
      response_type: "code";
      scope: string[];
      prompt: "none";
      state: string;
    }) => Promise<{ code: string }>;
  };
};

export type ActivityDeps = {
  /** The Embedded App SDK, made for this app. */
  sdk: (clientId: string) => Sdk;
  /** Points the bucket's signed links at the /storage mapping. */
  mapStorage: (storageHost: string) => void;
};

async function realDeps(): Promise<ActivityDeps> {
  const { DiscordSDK, patchUrlMappings } = await import("@discord/embedded-app-sdk");
  return {
    sdk: (clientId) => new DiscordSDK(clientId) as unknown as Sdk,
    mapStorage: (storageHost) =>
      patchUrlMappings([{ prefix: "/storage", target: storageHost }], {
        patchFetch: true,
        patchXhr: true,
        patchWebSocket: false,
        patchSrcAttributes: false,
      }),
  };
}

type State =
  { step: "starting" } | { step: "open"; token: string } | { step: "stopped"; message: string };

export function DiscordActivity({ deps }: { deps?: ActivityDeps }) {
  const [state, setState] = useState<State>({ step: "starting" });

  useEffect(() => {
    let gone = false;
    const stop = (message: string) => !gone && setState({ step: "stopped", message });
    (async () => {
      const config = (await (
        await fetch("/.proxy/convex-site/discord/activity-config")
      ).json()) as {
        clientId: string | null;
        storageHost: string | null;
      };
      if (!config.clientId || !config.storageHost) {
        return stop("Uploading inside Discord is not set up here. Use Open in browser instead.");
      }
      const use = deps ?? (await realDeps());
      use.mapStorage(config.storageHost);
      const sdk = use.sdk(config.clientId);
      await sdk.ready();
      const { code } = await sdk.commands.authorize({
        client_id: config.clientId,
        response_type: "code",
        scope: ["identify"],
        prompt: "none",
        state: "",
      });
      const answer = (await (
        await fetch("/.proxy/convex-site/discord/activity-key", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code, channelId: sdk.channelId ?? "" }),
        })
      ).json()) as { token?: string; message?: string };
      if (answer.token) {
        if (!gone) setState({ step: "open", token: answer.token });
      } else {
        stop(answer.message ?? "Ask the agent for a new upload link.");
      }
    })().catch(() => stop("Discord did not let this open. Use Open in browser instead."));
    return () => {
      gone = true;
    };
  }, [deps]);

  const convex = useMemo(
    () =>
      typeof window === "undefined"
        ? null
        : new ConvexReactClient(`${window.location.origin}/.proxy/convex`, {
            skipConvexDeploymentUrlCheck: true,
          }),
    [],
  );

  if (state.step === "open" && convex) {
    return (
      <ConvexProvider client={convex}>
        <ChatUploadPage token={state.token} />
      </ConvexProvider>
    );
  }
  return (
    <main className="bg-background flex min-h-svh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-lg flex-col gap-4">
        {state.step === "stopped" ? (
          <>
            <h1 className="text-xl font-semibold tracking-tight">
              Can&apos;t open the upload page
            </h1>
            <p className="text-muted-foreground text-sm" data-discord-activity-stopped>
              {state.message}
            </p>
          </>
        ) : (
          <>
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-40 w-full" />
          </>
        )}
      </div>
    </main>
  );
}
