import { describe, expect, it } from "vitest";
import type { Doc } from "./_generated/dataModel";
import { grantsOf, keptFrom } from "./integrations/microsoftLink";

const old = {
  connectedAt: 1,
  autoImport: false,
  recordingsFolderId: "folder",
  subscriptionId: "sub",
  subscriptionExpiresAt: 5,
  clientState: "state",
  sharedGranted: true,
  channelsGranted: true,
  includeShared: true,
  sharedSince: 3,
} as Doc<"microsoftConnections">;

describe("keptFrom", () => {
  it("keeps everything for the same account signing in again", () => {
    expect(keptFrom(old, old, 9)).toEqual({
      connectedAt: 1,
      autoImport: false,
      recordingsFolderId: "folder",
      subscriptionId: "sub",
      subscriptionExpiresAt: 5,
      clientState: "state",
    });
  });

  it("keeps only the import choice for another account, and starts fresh for a first one", () => {
    expect(keptFrom(old, null, 9)).toEqual({ connectedAt: 9, autoImport: false });
    expect(keptFrom(null, null, 9)).toEqual({ connectedAt: 9, autoImport: true });
  });
});

describe("grantsOf", () => {
  it("is nothing when nothing was allowed", () => {
    expect(grantsOf({}, null, 9)).toEqual({});
  });

  it("counts shared files from now when first allowed", () => {
    expect(grantsOf({ shared: true, channels: true }, null, 9)).toEqual({
      sharedGranted: true,
      channelsGranted: true,
      includeShared: true,
      sharedSince: 9,
    });
  });

  it("keeps the same account's grants and when shared files started", () => {
    expect(grantsOf({}, old, 9)).toEqual({
      sharedGranted: true,
      channelsGranted: true,
      includeShared: true,
      sharedSince: 3,
    });
  });

  it("starts shared files now when the same account had them off", () => {
    const off = { ...old, includeShared: undefined } as Doc<"microsoftConnections">;
    expect(grantsOf({ shared: true }, off, 9).sharedSince).toBe(9);
  });
});
