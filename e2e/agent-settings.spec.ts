import { type Browser, expect, type Page, test } from "./test";

// The team's agent settings in a real browser against a real backend: the owner picks a
// model and ticks default platforms, gives the team's agent instructions and a skill as
// published versions, and a member of the team sees them without being able to change them.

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
  await expect(jordan.getByText("Your own toolkit", { exact: true })).toBeVisible();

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
  await card(jordan).getByRole("checkbox", { name: "YouTube Shorts" }).click();
  await card(jordan).getByRole("checkbox", { name: "TikTok" }).click();
  await save.click();
  await expect(jordan.getByText("Agent settings saved.")).toBeVisible();
  await expect(save).toBeDisabled();

  await jordan.reload();
  await expect(card(jordan).getByRole("combobox", { name: "Model" })).toHaveText("Claude Opus 5.5");
  for (const name of ["TikTok", "YouTube Shorts"]) {
    await expect(card(jordan).getByRole("checkbox", { name })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  }
  await expect(card(jordan).getByRole("checkbox", { name: "LinkedIn" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("the owner gives the team's agent instructions and a skill, publishes, and puts an old version back", async () => {
  await jordan.goto("/settings/agent?tab=instructions");
  const instructions = jordan.getByRole("textbox", { name: "Instructions" });
  await instructions.fill("Captions never in all capitals.\nClips no longer than 45 seconds.");
  await jordan.getByRole("button", { name: "Add Skill" }).click();
  await jordan.getByLabel("Name").fill("Hook Ideas");
  await jordan.getByLabel("When To Use").click();
  await expect(jordan.getByLabel("Name")).toHaveValue("hook-ideas");
  await jordan.getByLabel("When To Use").fill("Use when someone asks for hooks.");
  await jordan.getByLabel("What To Do").fill("Write three hooks under eight words.");
  await jordan.getByLabel("What changed").fill("First rules and a hooks skill");
  await jordan.getByRole("button", { name: "Publish" }).click();
  await expect(
    jordan.getByText("Published. The agent uses it from the next message."),
  ).toBeVisible();
  await expect(jordan.getByRole("status")).toHaveText("The agent uses version 1.");

  // A second version, then the first put back: only the draft changes until it is published.
  await instructions.fill("Clips no longer than 30 seconds.");
  await jordan.getByRole("button", { name: "Publish" }).click();
  await expect(jordan.getByRole("status")).toHaveText("The agent uses version 2.");
  await jordan.getByRole("button", { name: "Put Back Version 1" }).click();
  await expect(jordan.getByRole("status")).toHaveText(
    "Unpublished changes. The agent uses version 2 until you publish.",
  );
  await expect(instructions).toHaveValue(/45 seconds/);

  await jordan.reload();
  await expect(instructions).toHaveValue(/45 seconds/);
  const versions = jordan.getByRole("list", { name: "Versions" });
  await expect(versions.getByText("First rules and a hooks skill")).toBeVisible();
  await expect(versions.getByText("In use")).toBeVisible();
});

test("a member sees the team's settings but cannot change them", async () => {
  await maya.goto("/settings/agent");
  await expect(card(maya).getByRole("checkbox", { name: "TikTok" })).toBeDisabled();
  await expect(card(maya).getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(card(maya).getByText("Only a team owner or admin can change this.")).toBeVisible();
  await maya.goto("/settings/agent?tab=instructions");
  // The draft holds version 1 again, put back by the owner above; members see it too.
  await expect(maya.getByRole("textbox", { name: "Instructions" })).toHaveValue(/45 seconds/);
  await expect(maya.getByRole("textbox", { name: "Instructions" })).toBeDisabled();
  await expect(maya.getByRole("button", { name: "Publish" })).toHaveCount(0);
});

test("What It Can Do lists what this agent server has, what it asks first and what it can't", async () => {
  await jordan.goto("/settings/agent");
  await jordan.getByRole("tab", { name: "What It Can Do" }).click();
  const can = jordan.getByRole("list", { name: "It can", exact: true });
  await expect(can.getByText("Build And Change Automations")).toBeVisible();
  await expect(can.getByText("Try Them On Your Files")).toBeVisible();
  // The test agent server has no sandbox, so there is no browser and no Code helper.
  await expect(can.getByText("Use A Browser")).toHaveCount(0);
  // A self-hosted owner runs the server, so is told what is off and how to switch it on.
  const off = jordan.getByRole("list", { name: "Off on your agent server" });
  await expect(off.getByText("Use A Browser")).toBeVisible();
  await expect(
    jordan.getByRole("list", { name: "It asks you first" }).getByText(/changing one/),
  ).toBeVisible();
  await expect(
    jordan.getByRole("list", { name: "It can't" }).getByText(/Delete your files/),
  ).toBeVisible();
  // The Setup tab names the model a team on Default gets.
  await jordan.getByRole("tab", { name: "Setup" }).click();
  await card(jordan).getByRole("combobox", { name: "Model" }).click();
  await jordan.getByRole("option", { name: "Default" }).click();
  await expect(card(jordan).getByText(/^Default is Claude Sonnet 5\.5/)).toBeVisible();
});

test("the owner of a self-hosted copy opens Mastra Studio, already signed in", async () => {
  await jordan.goto("/settings/agent?tab=studio");
  await expect(jordan.getByText(/applies to every team on this copy/)).toBeVisible();
  const [studio] = await Promise.all([
    jordan.context().waitForEvent("page"),
    jordan.getByRole("link", { name: /Open Studio/ }).click(),
  ]);
  await studio.waitForLoadState();
  await expect(studio).toHaveURL(/127\.0\.0\.1:4111\/studio/);
  // Studio keeps the token in memory and takes it out of the address bar.
  await expect(studio).not.toHaveURL(/auth_header/);
  // Its own calls to the agent server go through signed in, so it lists the agent. (A
  // reload would drop the token, which Studio keeps in memory only.)
  await expect(studio.getByText("Takewon").first()).toBeVisible({ timeout: 30_000 });
  await studio.close();
});

test("a member has no Studio, and the dashboard refuses to sign them into it", async () => {
  await maya.goto("/settings/agent");
  await expect(maya.getByRole("tab", { name: "What It Can Do" })).toBeVisible();
  await expect(maya.getByRole("tab", { name: "Studio" })).toHaveCount(0);
  await maya.goto(`/api/agent-studio?team=${teamId}`);
  await expect(maya).toHaveURL(/\/settings\/agent\?tab=studio&studio=not-allowed/);
});
