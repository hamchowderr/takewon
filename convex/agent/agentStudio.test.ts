import { afterEach, describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { studioAddress } from "./agentStudio";
import { addPerson, addTeam, backend } from "../test.setup";

afterEach(() => {
  delete process.env.OPERATOR_EMAILS;
  delete process.env.TAKEWON_EDITION;
  delete process.env.AGENT_URL;
});

// Studio changes the agent for every team on the server, so only whoever runs the copy
// may open it.
describe("who may open Studio", () => {
  test("on a self-hosted copy, owners and admins may; members may not", async () => {
    const t = backend();
    process.env.AGENT_URL = "https://agent.example.test/";
    const team = await addTeam(t, "Studio Team");
    const owner = await addPerson(t, "Owner", [team], "owner");
    const member = await addPerson(t, "Member", [team], "member");
    expect(await owner.as.query(api.agent.agentStudio.access, { organizationId: team })).toEqual({
      edition: "self-hosted",
      canOpen: true,
      address: "https://agent.example.test/studio",
    });
    expect(await member.as.query(api.agent.agentStudio.access, { organizationId: team })).toEqual({
      edition: "self-hosted",
      canOpen: false,
      address: null,
    });
  });

  test("on the hosted edition, a customer's owner may not; the operator may", async () => {
    const t = backend();
    process.env.TAKEWON_EDITION = "hosted";
    process.env.OPERATOR_EMAILS = "operator@example.test";
    process.env.AGENT_URL = "https://agent.example.test";
    const team = await addTeam(t, "Hosted Team");
    const owner = await addPerson(t, "Owner", [team], "owner");
    const operator = await addPerson(t, "Operator", [team], "member");
    const forOwner = await owner.as.query(api.agent.agentStudio.access, { organizationId: team });
    expect(forOwner).toMatchObject({ edition: "hosted", canOpen: false, address: null });
    const forOperator = await operator.as.query(api.agent.agentStudio.access, {
      organizationId: team,
    });
    expect(forOperator).toMatchObject({
      canOpen: true,
      address: "https://agent.example.test/studio",
    });
  });

  test("someone off the team is refused", async () => {
    const t = backend();
    const team = await addTeam(t, "Other Team");
    const stranger = await addPerson(t, "Stranger");
    await expect(
      stranger.as.query(api.agent.agentStudio.access, { organizationId: team }),
    ).rejects.toThrow();
  });

  test("with no agent address there is nowhere to open", () => {
    expect(studioAddress(undefined)).toBeNull();
    expect(studioAddress("  ")).toBeNull();
    expect(studioAddress("https://a.test//")).toBe("https://a.test/studio");
  });
});
