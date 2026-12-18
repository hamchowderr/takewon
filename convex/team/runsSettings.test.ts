import { afterEach, describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { fakeToolkitStorage } from "../test.toolkit";

// On the toolkit we lend everyone, how runs use it is set by whoever runs it, not by
// each team on it. A team on its own toolkit sets its own.
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await current?.finishInProgressScheduledFunctions();
  current = null;
  toolkit?.restore();
  delete process.env.HOSTED_TOOLKIT_URL;
  delete process.env.HOSTED_TOOLKIT_API_KEY;
  delete process.env.OPERATOR_EMAILS;
});

async function onOurToolkit() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  process.env.HOSTED_TOOLKIT_URL = "https://toolkit.example";
  process.env.HOSTED_TOOLKIT_API_KEY = "operator-key";
  toolkit = fakeToolkitStorage({});
  const t = backend();
  current = t;
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  await owner.as.action(api.integrations.toolkitConnections.connectOurs, { organizationId: team });
  return { t, team, owner };
}

describe("runs settings", () => {
  test("can't be changed by a team on the toolkit we lend", async () => {
    const { team, owner } = await onOurToolkit();
    await expect(
      owner.as.mutation(api.team.teamSettings.setMaxParallelJobs, {
        organizationId: team,
        maxParallelJobs: 5,
      }),
    ).rejects.toThrow(/Use your own toolkit/);
    await expect(
      owner.as.mutation(api.team.teamSettings.setStepRetries, {
        organizationId: team,
        stepRetries: 1,
      }),
    ).rejects.toThrow(/Use your own toolkit/);
  });

  test("can be changed by whoever runs that toolkit", async () => {
    const { team, owner } = await onOurToolkit();
    process.env.OPERATOR_EMAILS = "maya.ortiz@example.test";
    await owner.as.mutation(api.team.teamSettings.setMaxParallelJobs, {
      organizationId: team,
      maxParallelJobs: 5,
    });
    const settings = await owner.as.query(api.team.teamSettings.get, { organizationId: team });
    expect(settings.maxParallelJobs).toBe(5);
  });
});
