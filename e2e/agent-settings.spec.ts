import { type Browser, expect, type Page, test } from "./test";

// The team's agent in a real browser against a real backend: in Settings the owner picks a
// model, and in the Agent page's Knowledge the platforms clips are made for; on the Agent
// page the owner gives the team's agent instructions as published versions and puts an old
// one back, and a member of the team sees it all without being able to change it.

const TOOLKIT = "http://127.0.0.1:8767";
const PASSWORD = "agent-settings-e2e-1";
const stamp = Date.now().toString(36);
const emailOf = (name: string) => `${name}.${stamp}@example.test`;

async function signUp(browser: Browser, name: string, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill(name);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  return page;
}

async function auth<T>(page: Page, path: string, body?: unknown): Promise<T> {
  return await page.evaluate(
    async ([path, body]) => {
      const response = await fetch(`/api/auth/${path}`, {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return await response.json();
    },
    [path, body] as const,
  );
}

const card = (page: Page) => page.locator("#agent");

test.describe.configure({ mode: "serial" });

let jordan: Page;
let maya: Page;
let teamId: string;

test.beforeAll(async ({ browser }) => {
  jordan = await signUp(browser, "Jordan Lee", emailOf("jordan"));
  await jordan.getByPlaceholder("Your company or channel").fill("Salt House");
  await jordan.getByRole("button", { name: "Create team" }).click();
  await expect(jordan.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await jordan.goto("/settings/toolkit");
  await jordan.locator("#baseUrl").fill(TOOLKIT);
  await jordan.locator("#apiKey").fill("stand-in-key-1234");
  await jordan.getByRole("button", { name: "Test and connect" }).click();
  await expect(jordan.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  const [team] = await auth<{ id: string }[]>(jordan, "organization/list");
  teamId = team.id;
  maya = await signUp(browser, "Maya Ortiz", emailOf("maya"));
  const invitation = await auth<{ id: string }>(jordan, "organization/invite-member", {
    email: emailOf("maya"),
    role: "member",
    organizationId: team.id,
  });
  await auth(maya, "organization/accept-invitation", { invitationId: invitation.id });
  await auth(maya, "organization/set-active", { organizationId: team.id });
});

test.afterAll(async () => {
  for (const page of [jordan, maya]) await page?.context().close();
});

test("the owner sets the model and default platforms, and they are kept", async () => {
  await jordan.goto("/settings/agent");
  await expect(jordan.getByRole("heading", { level: 1, name: "Agent" })).toBeVisible();
  const save = card(jordan).getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();

  await card(jordan).getByRole("combobox", { name: "Model" }).click();
  await jordan.getByRole("option", { name: "Claude Opus 5.5" }).click();
  await expect(card(jordan).getByText(/most careful with long automations/)).toBeVisible();
  await save.click();
  await expect(jordan.getByText("Agent settings saved.")).toBeVisible();
  await expect(save).toBeDisabled();

  // Where clips go is part of what the agent knows, on the Agent page.
  await jordan.goto("/agent");
  await jordan.getByRole("tab", { name: "Knowledge" }).click();
  const platforms = jordan.getByRole("region", { name: "Where clips go" });
  await platforms.getByRole("checkbox", { name: "YouTube Shorts" }).click();
  await expect(platforms.getByRole("checkbox", { name: "YouTube Shorts" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await platforms.getByRole("checkbox", { name: "TikTok" }).click();
  await expect(platforms.getByRole("checkbox", { name: "TikTok" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(platforms.getByRole("status")).toHaveText("Saved.");

  await jordan.goto("/settings/agent");
  await expect(card(jordan).getByRole("combobox", { name: "Model" })).toHaveText("Claude Opus 5.5");
  await jordan.goto("/agent");
  await jordan.getByRole("tab", { name: "Knowledge" }).click();
  for (const name of ["TikTok", "YouTube Shorts"]) {
    await expect(platforms.getByRole("checkbox", { name })).toHaveAttribute("aria-checked", "true");
  }
  await expect(platforms.getByRole("checkbox", { name: "LinkedIn" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("on the Agent page the owner publishes instructions and puts an old version back", async () => {
  await jordan.goto("/agent");
  await expect(jordan.getByRole("heading", { level: 1, name: "Agent" })).toBeVisible();
  // The Try It panel sits beside the tabs.
  await expect(jordan.getByRole("complementary", { name: "Try It" })).toBeVisible();

  const instructions = jordan.getByRole("textbox", { name: "Instructions" });
  const bar = jordan.getByRole("region", { name: "Unpublished changes" });
  const standing = jordan
    .locator("header")
    .filter({ has: jordan.getByRole("heading", { level: 1, name: "Agent" }) });
  // With nothing written yet, an example is one click away.
  await jordan.getByRole("button", { name: /Clips no longer than 30 seconds/ }).click();
  await expect(instructions).toHaveValue("Clips no longer than 30 seconds.");
  await instructions.fill("Captions never in all capitals.\nClips no longer than 45 seconds.");
  await jordan.getByRole("button", { name: "Save To Draft" }).click();
  await expect(standing).toContainText("Using takewon's own setup · Changes not published");
  // Every button in the header stays clear of the Try It panel beside it.
  const tryIt = await jordan.getByRole("complementary", { name: "Try It" }).boundingBox();
  for (const button of await standing.getByRole("button").all()) {
    const box = await button.boundingBox();
    if (box && tryIt) expect(box.x + box.width).toBeLessThanOrEqual(tryIt.x);
  }
  await bar.getByRole("button", { name: "Publish" }).click();
  await jordan.getByLabel("What changed").fill("First rules");
  await jordan.getByRole("button", { name: "Publish Version 1" }).click();
  await expect(jordan.getByText("Published version 1.", { exact: false })).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(standing).toContainText("Version 1 in use since");

  // A second version, then the first put back: only the draft changes until it is published.
  await jordan.getByRole("button", { name: "Edit" }).click();
  await instructions.fill("Clips no longer than 30 seconds.");
  await jordan.getByRole("button", { name: "Save To Draft" }).click();
  await bar.getByRole("button", { name: "Publish" }).click();
  await jordan.getByRole("button", { name: "Publish Version 2" }).click();
  await expect(bar).toHaveCount(0);

  await jordan.getByRole("button", { name: "Versions" }).click();
  const versions = jordan.getByRole("list", { name: "Versions" });
  await expect(versions.getByText("First rules")).toBeVisible();
  const first = versions.getByRole("listitem").filter({ hasText: "Version 1" });
  await first.getByRole("button", { name: "See What Changed" }).click();
  await expect(first.getByText(/instructions are different from version 2/)).toBeVisible();
  await first.getByRole("button", { name: "Put Back" }).click();
  await jordan.getByRole("button", { name: "Close Versions" }).click();
  await expect(standing).toContainText("Version 2 in use since");
  await expect(standing).toContainText("Changes not published");

  await jordan.reload();
  await jordan.getByRole("tab", { name: "Instructions" }).click();
  await expect(instructions).toHaveValue(/45 seconds/);
});

test("Skills lists takewon's own skills and asks takewon to make the team's", async () => {
  await jordan.goto("/agent?tab=skills");
  await expect(jordan.getByRole("list", { name: "takewon's own skills" })).toBeVisible();
  await jordan.getByRole("button", { name: /Ask takewon To Make One/ }).click();
  const panel = jordan.getByRole("complementary", { name: "Try It" });
  await expect(panel.getByPlaceholder("Tell takewon what skill to make…")).toBeFocused();
  await panel.getByRole("button", { name: "Try It" }).click();
  await expect(panel.getByPlaceholder("Ask something to try it…")).toBeVisible();
});

test("a member sees the team's settings and agent but cannot change them", async () => {
  await maya.goto("/settings/agent");
  await expect(card(maya).getByRole("combobox", { name: "Model" })).toBeDisabled();
  await expect(card(maya).getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(card(maya).getByText("Only a team owner or admin can change this.")).toBeVisible();
  await maya.goto("/agent");
  // The draft holds version 1 again, put back by the owner above; members see it too.
  const instructions = maya.getByRole("textbox", { name: "Instructions" });
  await expect(instructions).toHaveValue(/45 seconds/);
  await expect(instructions).toHaveAttribute("readonly", "");
  await expect(maya.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await maya.getByRole("tab", { name: "Skills" }).click();
  await expect(maya.getByRole("button", { name: /Add From Library/ })).toHaveCount(0);
  await maya.getByRole("tab", { name: "Knowledge" }).click();
  await expect(
    maya.getByRole("region", { name: "Where clips go" }).getByRole("checkbox", { name: "TikTok" }),
  ).toBeDisabled();
});

test("Tools lists what this agent server has, and an owner's setting is kept", async () => {
  await jordan.goto("/agent?tab=tools");
  const automations = jordan.getByRole("list", { name: "Automations", exact: true });
  const build = automations.getByRole("combobox", { name: "Build And Change Automations" });
  await expect(build).toHaveText(/Ask First/);
  await build.click();
  await jordan.getByRole("option", { name: /Always Allow/ }).click();
  await expect(build).toHaveText(/Always Allow/);
  await jordan.reload();
  await expect(
    jordan
      .getByRole("list", { name: "Automations", exact: true })
      .getByRole("combobox", { name: "Build And Change Automations" }),
  ).toHaveText(/Always Allow/);
  await expect(
    jordan
      .getByRole("list", { name: "Other Tools", exact: true })
      .getByRole("combobox", { name: "Make, Move And Rename Files" }),
  ).toHaveText(/Ask First/);
  await expect(jordan.getByText("Read Your Team's Work")).toHaveCount(0);
  // The test agent server has no sandbox, so there is no browser: a self-hosted owner sees
  // it as Not Set Up, linked to where it is switched on, and no setting names on the page.
  const browser = jordan
    .getByRole("list", { name: "Other Tools", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Use A Browser" });
  await expect(browser.getByRole("link", { name: "Not Set Up" })).toHaveAttribute(
    "href",
    /self-hosting\.md#agent-server/,
  );
  await expect(jordan.getByRole("main")).not.toContainText(/WORKSPACE_BROWSER|AGENT_STUDIO/);
  // Settings → Agent names the model a team on Default gets.
  await jordan.goto("/settings/agent");
  await card(jordan).getByRole("combobox", { name: "Model" }).click();
  await jordan.getByRole("option", { name: "Default" }).click();
  await expect(card(jordan).getByText(/^Default is Claude Sonnet 5\.5/)).toBeVisible();
});

test("the owner of a self-hosted copy opens Mastra Studio, already signed in", async () => {
  await jordan.goto("/agent");
  const [studio] = await Promise.all([
    jordan.context().waitForEvent("page"),
    jordan.getByRole("link", { name: /Open In Studio/ }).click(),
  ]);
  await studio.waitForLoadState();
  await expect(studio).toHaveURL(/127\.0\.0\.1:4111\/studio/);
  // Studio keeps the token in memory and takes it out of the address bar.
  await expect(studio).not.toHaveURL(/auth_header/);
  // Its own calls to the agent server go through signed in, so it lists the agent. (A
  // reload would drop the token, which Studio keeps in memory only.)
  await expect(studio.getByText("takewon").first()).toBeVisible({ timeout: 30_000 });
  await studio.close();
});

test("a member has no Studio, and the dashboard refuses to sign them into it", async () => {
  await maya.goto("/agent");
  await expect(maya.getByRole("tab", { name: "Tools" })).toBeVisible();
  await expect(maya.getByRole("link", { name: /Open In Studio/ })).toHaveCount(0);
  await maya.goto(`/api/agent-studio?team=${teamId}`);
  await expect(maya).toHaveURL(/\/agent\?studio=not-allowed/);
  await expect(maya.getByText(/^Only a team owner or admin on a self-hosted copy/)).toBeVisible();
});
