import { describe, expect, it } from "vitest";
import { finishedFolder, wantedName } from "./keepFinished";

describe("finishedFolder", () => {
  it("puts a run's files under Finished/ and the automation", () => {
    expect(finishedFolder({ automationName: "Weekly shorts", deliveryFolder: null })).toBe(
      "Finished/Weekly shorts/",
    );
  });

  it("uses the client's folder, and a safe name", () => {
    expect(finishedFolder({ automationName: " a/b ", deliveryFolder: "Clients/Acme/" })).toBe(
      "Clients/Acme/a-b/",
    );
    expect(finishedFolder({ automationName: "  ", deliveryFolder: null })).toBe(
      "Finished/Automation/",
    );
  });
});

describe("wantedName", () => {
  it("adds the ending only when it is missing", () => {
    expect(wantedName("Clip.MP4", ".mp4")).toBe("Clip.MP4");
    expect(wantedName("Clip", ".mp4")).toBe("Clip.mp4");
  });

  it("makes slashes safe", () => {
    expect(wantedName("a/b\\c", ".mp4")).toBe("a-b-c.mp4");
  });
});
