import { api } from "@convex/_generated/api";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, convexClients } from "@/test/convex";

import { type ActivityDeps, DiscordActivity } from "./discord-activity";

// Discord and the dashboard's HTTP actions are stand-ins here: the Embedded App SDK says
// who the person is, and the dashboard hands over the key to their upload link.

const TOKEN = "c".repeat(48);
let asked: { url: string; body: unknown }[] = [];
let config: { clientId: string | null; storageHost: string | null } = {
  clientId: "1572508054010855424",
  storageHost: "files.example.test",
};
let key: { token?: string; message?: string } = { token: TOKEN };

function deps() {
  const mapped: string[] = [];
  const authorize = vi.fn(async () => ({ code: "discord-code" }));
  const sdk: ActivityDeps = {
    sdk: () => ({ channelId: "C0VIDEO", ready: async () => {}, commands: { authorize } }),
    mapStorage: (host) => mapped.push(host),
  };
  return { sdk, mapped, authorize };
}

beforeEach(() => {
  asked = [];
  convexClients.length = 0;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    asked.push({ url: input, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (input.endsWith("/activity-config")) return Response.json(config);
    return Response.json(key);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  config = { clientId: "1572508054010855424", storageHost: "files.example.test" };
  key = { token: TOKEN };
});

describe("the upload page inside Discord", () => {
  test("signs the person in with Discord and opens their upload link, all through Discord's proxy", async () => {
    answerQuery(api.chatUploads.about, {
      state: "open",
      teamName: "Salt House",
      personName: "Sam",
      app: "discord",
      expiresAt: Date.now() + 30 * 60_000,
      files: [],
    });
    const { sdk, mapped, authorize } = deps();
    render(<DiscordActivity deps={sdk} />);

    expect(await screen.findByRole("heading", { name: "Send files to Salt House" })).toBeTruthy();
    expect(screen.getByText(/the agent in Discord can work on them/)).toBeTruthy();
    expect(mapped).toEqual(["files.example.test"]);
    expect(authorize).toHaveBeenCalledWith(
      expect.objectContaining({ scope: ["identify"], prompt: "none" }),
    );
    expect(asked.map((one) => one.url)).toEqual([
      "/.proxy/convex-site/discord/activity-config",
      "/.proxy/convex-site/discord/activity-key",
    ]);
    expect(asked[1]!.body).toEqual({ code: "discord-code", channelId: "C0VIDEO" });
    expect(convexClients).toEqual([`${window.location.origin}/.proxy/convex`]);
  });

  test("someone with no open upload link is told what to do", async () => {
    key = { message: "Ask the agent for a new upload link." };
    render(<DiscordActivity deps={deps().sdk} />);
    expect(await screen.findByRole("heading", { name: "Can't open the upload page" })).toBeTruthy();
    expect(screen.getByText("Ask the agent for a new upload link.")).toBeTruthy();
  });

  test("a dashboard without the Activity set up points to the browser link", async () => {
    config = { clientId: null, storageHost: null };
    const { sdk, authorize } = deps();
    render(<DiscordActivity deps={sdk} />);
    await waitFor(() => expect(screen.getByText(/Use Open in browser instead/)).toBeTruthy());
    expect(authorize).not.toHaveBeenCalled();
  });
});
