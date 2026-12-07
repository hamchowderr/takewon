import { type Browser, expect, type Page, test } from "./test";

import { CUSTOMER_TYPES, tagsFor } from "./customer-types";

// An agency editor is invited to the team, then signs up on their own instead of from the
// invitation's link. The first setup step offers the team they were invited to, and
// joining it takes them in. They are not asked to make a team of their own.

const PASSWORD = "join-invite-e2e-1";
const stamp = Date.now().toString(36);
const emailOf = (name: string) => `${name}.${stamp}@example.test`;
const agency = CUSTOMER_TYPES.find((type) => type.id === "agency")!;

async function signUp(browser: Browser, name: string, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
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

test(
  "an invited editor who signs up on their own joins the team they were invited to",
  { tag: tagsFor(agency) },
  async ({ browser }) => {
    const owner = await signUp(browser, agency.person, emailOf("owner"));
    await owner.getByPlaceholder("Your company or channel").fill(agency.team);
    await owner.getByRole("button", { name: "Create team" }).click();
    await expect(owner.getByRole("heading", { name: "Add your brand" })).toBeVisible({
      timeout: 30_000,
    });
    const [team] = await auth<{ id: string }[]>(owner, "organization/list");
    await auth(owner, "organization/invite-member", {
      email: emailOf("editor"),
      role: "member",
      organizationId: team.id,
    });

    const editor = await signUp(browser, "Theo Grant", emailOf("editor"));
    await expect(editor.getByRole("heading", { name: "Join your team" })).toBeVisible();
    // Invited, so not asked to make a team of their own.
    await expect(editor.getByRole("heading", { name: "Name your team" })).toHaveCount(0);
    await expect(editor.getByRole("button", { name: "Create team" })).toHaveCount(0);
    const invites = editor.getByRole("list", { name: "Teams you are invited to" });
    await expect(invites).toContainText(agency.team);
    await editor.getByRole("button", { name: `Join ${agency.team}` }).click();
    await expect(editor).toHaveURL(/\/$/, { timeout: 30_000 });

    const teams = await auth<{ id: string; name: string }[]>(editor, "organization/list");
    expect(teams.map((each) => each.name)).toEqual([agency.team]);

    await owner.context().close();
    await editor.context().close();
  },
);
