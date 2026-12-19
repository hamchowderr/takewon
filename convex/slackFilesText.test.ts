import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { notSavedText } from "./integrations/slackFiles";

describe("notSavedText", () => {
  it("gives our own reason when there is one", () => {
    const caught = new ConvexError({ code: "slack_refused", message: "Slack said no." });
    expect(notSavedText("talk.mp4", caught)).toBe(
      "talk.mp4 could not be saved to the Library. Slack said no. Ask me for an upload page to send it another way.",
    );
  });

  it("keeps other errors' text out of the thread", () => {
    expect(notSavedText("talk.mp4", new Error("socket hang up"))).toBe(
      "talk.mp4 could not be saved to the Library. Ask me for an upload page to send it another way.",
    );
  });
});
