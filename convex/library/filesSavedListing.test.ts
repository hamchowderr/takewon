import { afterEach, describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * Files shows a folder as it was last read at once, and reads the bucket again behind it,
 * so a visit does not wait on the toolkit and the bucket before anything shows.
 */
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
afterEach(() => toolkit?.restore());

async function teamWithFiles() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  toolkit = fakeToolkitStorage();
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, maya.id);
  return { t, team, maya, toolkit };
}

describe("the saved listing", () => {
  test("is empty before a folder is first read", async () => {
    const { team, maya } = await teamWithFiles();
    expect(
      await maya.as.query(api.library.files.savedListing, { organizationId: team, prefix: "" }),
    ).toBeNull();
  });

  test("keeps what a folder held when it was last read", async () => {
    const { team, maya, toolkit } = await teamWithFiles();
    toolkit.put(`teams/${team}/Uploads/one.mp4`);
    toolkit.put(`teams/${team}/talk.mp4`);
    await maya.as.action(api.library.files.list, { organizationId: team, prefix: "" });

    const saved = await maya.as.query(api.library.files.savedListing, {
      organizationId: team,
      prefix: "",
    });
    expect(saved?.folders.map((folder) => folder.name)).toEqual(["Uploads"]);
    expect(saved?.files.map((file) => file.name)).toEqual(["talk.mp4"]);
    // Details come from the live queries on the page, not from the saved copy.
    expect(saved?.files[0].details).toBeNull();
  });

  test("follows the bucket on the next read", async () => {
    const { team, maya, toolkit } = await teamWithFiles();
    toolkit.put(`teams/${team}/talk.mp4`);
    await maya.as.action(api.library.files.list, { organizationId: team, prefix: "" });
    toolkit.put(`teams/${team}/second.mp4`);
    await maya.as.action(api.library.files.list, { organizationId: team, prefix: "" });

    const saved = await maya.as.query(api.library.files.savedListing, {
      organizationId: team,
      prefix: "",
    });
    expect(saved?.files.map((file) => file.name).sort()).toEqual(["second.mp4", "talk.mp4"]);
  });

  test("is only shown to the team's own members", async () => {
    const { t, team, maya } = await teamWithFiles();
    await maya.as.action(api.library.files.list, { organizationId: team, prefix: "" });
    const other = await addTeam(t, "Pine Studio");
    const olu = await addPerson(t, "Olu Bello", [other], "owner");
    await expect(
      olu.as.query(api.library.files.savedListing, { organizationId: team, prefix: "" }),
    ).rejects.toThrow();
  });
});
