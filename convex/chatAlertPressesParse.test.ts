import { describe, expect, it } from "vitest";
import { pressedOf } from "./review/chatAlertPresses";
import { actionIdFor } from "./lib/chatAlerts/chatFormats";

const press = {
  user: { id: "U1" },
  container: { channel_id: "C1" },
  actions: [{ action_id: actionIdFor("approve"), value: "step1" }],
};

describe("pressedOf", () => {
  it("reads the approval, decision, presser and channel", () => {
    expect(pressedOf(press)).toEqual({
      runStepId: "step1",
      decision: "approve",
      slackUserId: "U1",
      channel: "C1",
    });
  });

  it("falls back to the message channel and finds a send-back among other buttons", () => {
    expect(
      pressedOf({
        user: { id: "U1" },
        channel: { id: "C2" },
        actions: [
          { action_id: "other", value: "x" },
          { action_id: actionIdFor("send_back"), value: "step2" },
        ],
      }),
    ).toEqual({ runStepId: "step2", decision: "send_back", slackUserId: "U1", channel: "C2" });
  });

  it("is null without a presser, a channel, a step or a decision button", () => {
    expect(pressedOf({ ...press, user: {} })).toBeNull();
    expect(pressedOf({ ...press, container: {} })).toBeNull();
    expect(pressedOf({ ...press, actions: [{ action_id: actionIdFor("approve") }] })).toBeNull();
    expect(pressedOf({ ...press, actions: [{ action_id: "other", value: "step1" }] })).toBeNull();
  });
});
