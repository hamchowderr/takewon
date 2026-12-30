import { describe, expect, it } from "vitest";
import type { Doc } from "../_generated/dataModel";
import { grantsOf, keptFrom } from "./microsoftLink";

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
  const none = { files: true, oneDrive: false, shared: false, channels: false };

  it("is nothing when nothing more was allowed", () => {
    expect(grantsOf(none, null, 9)).toEqual({
      result: "connected",
      fields: {
        sharedGranted: undefined,
        channelsGranted: undefined,
        includeShared: undefined,
        sharedSince: undefined,
      },
    });
  });

  it("an account that allowed shared files before connects with them off", () => {
    const { result, fields } = grantsOf({ ...none, shared: true }, null, 9);
    expect(result).toBe("connected");
    expect(fields).toMatchObject({ sharedGranted: true, includeShared: undefined });
  });

  it("switches shared files on from now when the same account first allows them", () => {
    const fresh = { ...old, sharedGranted: undefined, channelsGranted: undefined };
    const off = { ...fresh, includeShared: undefined } as Doc<"microsoftConnections">;
    expect(grantsOf({ ...none, shared: true }, off, 9)).toEqual({
      result: "shared",
      fields: {
        sharedGranted: true,
        channelsGranted: undefined,
        includeShared: true,
        sharedSince: 9,
      },
    });
  });

  it("says channels when the same account first allows them", () => {
    const fresh = { ...old, channelsGranted: undefined } as Doc<"microsoftConnections">;
    const grants = { ...none, shared: true, channels: true };
    expect(grantsOf(grants, fresh, 9).result).toBe("channels");
  });

  it("keeps the same account's grants and when shared files started", () => {
    expect(grantsOf(none, old, 9)).toEqual({
      result: "connected",
      fields: { sharedGranted: true, channelsGranted: true, includeShared: true, sharedSince: 3 },
    });
  });
});
