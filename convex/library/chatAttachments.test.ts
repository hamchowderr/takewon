import { afterEach, describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * A file attached in the agent chat goes to the team's bucket as an upload, never into a
 * database: it is kept in Uploads/Chat/, joins the library, and starts no automation.
 */

let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await current?.finishInProgressScheduledFunctions();
  current = null;
  toolkit?.restore();
});

async function studio() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  toolkit = fakeToolkitStorage();
  const t = backend();
  current = t;
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, owner.id);
  return { t, team, owner };
}

describe("chat attachments", () => {
  test("go to Uploads/Chat/ and join the library", async () => {
    const { t, team, owner } = await studio();
    const started = await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "Mood Board.png",
      contentType: "image/png",
      size: 2048,
      purpose: "chat",
    });
    expect(started.uploadUrl).toMatch(/method=PUT/);
    await owner.as.mutation(api.library.storage.finishUpload, { uploadId: started.uploadId });
    const upload = await t.run((ctx) => ctx.db.get(started.uploadId));
    expect(upload?.key).toBe("Uploads/Chat/Mood Board.png");
    expect(upload?.purpose).toBe("chat");
    expect(upload?.status).toBe("ready");
    const item = await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", started.uploadId))
        .first(),
    );
    expect(item).not.toBeNull();
  });
});
