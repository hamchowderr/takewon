import { describe, expect, test, vi } from "vitest";
import { api, components } from "../_generated/api";
import { linkedAccounts } from "../lib/linkAccount.testkit";
import { beginMicrosoft, microsoftBack } from "../lib/microsoftLink.testkit";
import { addTeam } from "../test.setup";
import {
  codes,
  connect as link,
  JORDAN,
  LOGIN,
  setUp as setUpMicrosoft,
} from "./microsoft.testkit";

// OneDrive files: a member connects their own OneDrive from Settings with the dashboard's
// Microsoft app. The sign-in links the same Microsoft account as Microsoft 365's, with
// OneDrive's scopes, and the connection is kept apart from a Microsoft 365 one.

const setUp = () => setUpMicrosoft({ toolkit: false });
type SetUp = Awaited<ReturnType<typeof setUp>>;

/** Connects OneDrive from Settings for `person`, Microsoft answering with `code`. */
const connect = (setup: SetUp, { person = setup.owner, team = setup.team, code = "c1" } = {}) =>
  link(setup, JORDAN, { person, team, code, service: "onedrive" });

describe("connecting OneDrive", () => {
  test("a member signs in once and their OneDrive is connected", async () => {
    const setup = await setUp();
    const { t, team, owner } = setup;
    const begun = await beginMicrosoft(t, owner, "onedrive");
    const start = new URL(begun.url);
    expect(start.origin + start.pathname).toBe(`${LOGIN}/oauth2/v2.0/authorize`);
    expect(new Set(start.searchParams.get("scope")?.split(" "))).toEqual(
      new Set(["offline_access", "User.Read", "Files.ReadWrite"]),
    );
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/microsoft/callback");

    codes.c1 = JORDAN;
    const back = { person: owner, team, service: "onedrive" as const, query: "code=c1" };
    expect(await microsoftBack(t, begun, back)).toBe("connected");
    const seen = await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team });
    expect(seen?.ready).toBe(true);
    expect(seen?.me).toMatchObject({
      name: "Jordan Lee",
      email: "jordan@salthouse.test",
      autoImport: true,
      needsReconnect: false,
    });
    // Kept apart from Microsoft 365 recordings, which stay off.
    const microsoft = await owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: team,
    });
    expect(microsoft?.me).toBeNull();
    // The tokens are on the member's Better Auth account, encrypted.
    const rows = await t.run((ctx) => ctx.db.query("oneDriveConnections").collect());
    const [account] = await linkedAccounts(t, "microsoft");
    expect(rows).toHaveLength(1);
    expect(rows[0].authAccountId).toBe(account._id);
    expect(account.accessToken).not.toContain("access-c1");
  });

  test("Microsoft 365 and OneDrive share one linked account", async () => {
    const setup = await setUp();
    expect(await connect(setup)).toBe("connected");
    expect(await link(setup, JORDAN, { code: "c2" })).toBe("connected");
    const accounts = await linkedAccounts(setup.t, "microsoft");
    expect(accounts).toHaveLength(1);
    // Disconnecting one keeps the account for the other.
    await setup.owner.as.mutation(api.integrations.oneDrive.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await linkedAccounts(setup.t, "microsoft")).toHaveLength(1);
    await setup.owner.as.mutation(api.integrations.microsoft.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await linkedAccounts(setup.t, "microsoft")).toEqual([]);
  });

  test("teammates see whose OneDrive is connected, not its details", async () => {
    const setup = await setUp();
    await connect(setup);
    const seen = await setup.member.as.query(api.integrations.oneDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(seen?.me).toBeNull();
    expect(seen?.others).toEqual([{ name: "Jordan Lee", memberName: "Jordan Lee" }]);
  });

  test("one OneDrive belongs to one person on one team", async () => {
    const setup = await setUp();
    expect(await connect(setup)).toBe("connected");
    // Someone else's Microsoft account: Better Auth refuses to link it.
    expect(await connect(setup, { person: setup.member, code: "c2" })).toBe("refused");
    const other = await addTeam(setup.t, "Other Team");
    await setup.t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "member",
          data: { organizationId: other, userId: setup.owner.id, role: "member", createdAt: 1 },
        },
      }),
    );
    expect(await connect(setup, { team: other, code: "c3" })).toBe("taken");
  });

  test("a cancelled sign-in is refused, and the log says Microsoft's reason, never a code", async () => {
    const setup = await setUp();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const begun = await beginMicrosoft(setup.t, setup.owner, "onedrive");
    const back = { person: setup.owner, team: setup.team, service: "onedrive" as const };
    expect(
      await microsoftBack(setup.t, begun, {
        ...back,
        query: "error=invalid_request&error_description=AADSTS50011%20bad%20address",
      }),
    ).toBe("refused");
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/sign-in refused.*invalid_request.*AADSTS50011 bad address/),
    );
    const again = await beginMicrosoft(setup.t, setup.owner, "onedrive");
    expect(await microsoftBack(setup.t, again, { ...back, query: "code=secret-code-1" })).toBe(
      "refused",
    );
    expect(warn.mock.calls.flat().join(" ")).not.toContain("secret-code-1");
    warn.mockRestore();
  });

  test("an account that did not allow writing files is let go", async () => {
    const setup = await setUp();
    codes.c1 = JORDAN;
    expect(
      await link(setup, JORDAN, {
        service: "onedrive",
        scopes: ["offline_access", "User.Read", "Files.Read"],
      }),
    ).toBe("missing_access");
  });

  test("it cannot start until the dashboard has a Microsoft app", async () => {
    const { team, owner } = await setUp();
    delete process.env.MICROSOFT_CLIENT_SECRET;
    expect(await owner.as.action(api.integrations.oneDrive.attach, { organizationId: team })).toBe(
      "not_ready",
    );
    const seen = await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team });
    expect(seen?.ready).toBe(false);
  });

  test("auto import switches off and on, and disconnecting forgets the OneDrive", async () => {
    const setup = await setUp();
    const { t, team, owner } = setup;
    await connect(setup);
    await owner.as.mutation(api.integrations.oneDrive.setAutoImport, {
      organizationId: team,
      autoImport: false,
    });
    expect(
      (await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team }))?.me
        ?.autoImport,
    ).toBe(false);
    await owner.as.mutation(api.integrations.oneDrive.disconnect, { organizationId: team });
    expect(
      (await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team }))?.me,
    ).toBeNull();
    expect(await t.run((ctx) => ctx.db.query("oneDriveConnections").collect())).toEqual([]);
  });
});
