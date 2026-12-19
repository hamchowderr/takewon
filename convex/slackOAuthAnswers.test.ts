import { describe, expect, it } from "vitest";
import { installOf, signedInOf } from "./integrations/slackOAuth";

const added = {
  ok: true,
  team: { id: "T1", name: "Studio" },
  authed_user: { id: "U1" },
  access_token: "xoxb-1",
  bot_user_id: "B1",
};

describe("installOf", () => {
  it("reads the workspace, bot and person who added it", () => {
    expect(installOf(added)).toEqual({
      slackTeamId: "T1",
      slackTeamName: "Studio",
      installerId: "U1",
      botToken: "xoxb-1",
      botUserId: "B1",
    });
  });

  it("names the workspace by its id when Slack gives no name", () => {
    expect(installOf({ ...added, team: { id: "T1" } })?.slackTeamName).toBe("T1");
  });

  it("is null when Slack refused or left out the workspace, token or bot", () => {
    expect(installOf(null)).toBeNull();
    expect(installOf({ ...added, ok: false })).toBeNull();
    expect(installOf({ ...added, team: {} })).toBeNull();
    expect(installOf({ ...added, access_token: 5 })).toBeNull();
    expect(installOf({ ...added, bot_user_id: "" })).toBeNull();
  });
});

describe("signedInOf", () => {
  const me = { ok: true, "https://slack.com/user_id": "U1", "https://slack.com/team_id": "T1" };

  it("reads the Slack person and workspace", () => {
    expect(signedInOf(me)).toEqual({ slackUserId: "U1", slackTeamId: "T1" });
  });

  it("is null when Slack refused or left either out", () => {
    expect(signedInOf(null)).toBeNull();
    expect(signedInOf({ ...me, ok: false })).toBeNull();
    expect(signedInOf({ ...me, "https://slack.com/team_id": undefined })).toBeNull();
  });
});
