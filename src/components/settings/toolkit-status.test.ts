import { describe, expect, test } from "vitest";

import { statusNote, toolkitFacts } from "./toolkit-card";

const CONNECTION = {
  _id: "t1" as never,
  ours: false,
  baseUrl: "https://toolkit.example.com",
  apiKeyHint: "abcd",
  status: "ok" as const,
  buildNumber: null,
  bucket: "media",
  lastCheckedAt: 0,
  lastError: null,
};

describe("the toolkit status card", () => {
  test("a customer on ours sees only when it was checked", () => {
    expect(toolkitFacts({ ...CONNECTION, ours: true }, false).map(([label]) => label)).toEqual([
      "Last Checked",
    ]);
  });

  test("a team's own toolkit lists its key, build and bucket; ours never shows a key", () => {
    const own = toolkitFacts(CONNECTION, true);
    expect(own.map(([label]) => label)).toEqual([
      "Last Checked",
      "Address",
      "Key",
      "Build",
      "Files Go To",
    ]);
    expect(own[0]![1]).toBe("Not yet");
    expect(own[2]![1]).toBe("Ends abcd");
    expect(own[3]![1]).toBe("Not known yet");
    expect(own[4]![1]).toBe("The media bucket");
    expect(toolkitFacts({ ...CONNECTION, ours: true }, true).map(([label]) => label)).not.toContain(
      "Key",
    );
  });

  test("says who runs it", () => {
    expect(statusNote(false, true)).toMatch(/Run by your team/);
    expect(statusNote(true, true)).toMatch(/Only you see its details/);
    expect(statusNote(true, false)).toMatch(/Nothing to set up/);
  });
});
