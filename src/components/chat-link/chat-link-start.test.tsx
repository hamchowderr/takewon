import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { mutationOf, place } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { ChatLinkStart } from "./chat-link-start";

const setActive = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => ({
  authClient: { organization: { setActive } },
}));

// Where a chat app's bot sends someone it doesn't know yet: straight on to that app's own
// sign-in, with nothing to copy.

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
  setActive.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("connecting a chat account from the bot's link", () => {
  test.each([
    ["slack", api.integrations.slackOAuth.start, "https://slack.com/openid/connect/authorize"],
    ["discord", api.integrations.discord.startLink, "https://discord.com/oauth2/authorize"],
    ["telegram", api.integrations.telegram.startLink, "https://t.me/TakewonBot?start=abc"],
    ["teams", api.integrations.microsoftTeams.startLink, "https://login.microsoftonline.com/x"],
  ] as const)("%s opens that app's own sign-in at once", async (app, start, url) => {
    place.search = `?team=${TEAM.id}`;
    mutationOf(start).mockResolvedValue(url);
    renderInApp(<ChatLinkStart app={app} />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(url));
    expect(mutationOf(start)).toHaveBeenCalledWith({ organizationId: TEAM.id, kind: "person" });
    expect(setActive).not.toHaveBeenCalled();
  });

  test("switches to the bot's team first, and says so when they are not on it", async () => {
    place.search = "?team=another-team";
    setActive.mockResolvedValue({ error: { message: "not a member" } });
    renderInApp(<ChatLinkStart app="slack" />);
    expect(await screen.findByText(/not on the team that uses this Slack/)).toBeInTheDocument();
    expect(setActive).toHaveBeenCalledWith({ organizationId: "another-team" });
    expect(mutationOf(api.integrations.slackOAuth.start)).not.toHaveBeenCalled();
  });

  test("shows what went wrong, with a way to try again", async () => {
    mutationOf(api.integrations.slackOAuth.start).mockRejectedValue(
      new Error("Slack is not set up"),
    );
    renderInApp(<ChatLinkStart app="slack" />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
