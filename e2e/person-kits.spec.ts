import { type Browser, expect, type Page, test } from "./test";

// A person's own brand kit, in a real browser against a real backend: a teammate opens
// My Brand Kit from the Brand page, fills in who they are on camera and a colour of their
// own, then picks "Brand: Me" for an automation and for the files they send.

const TOOLKIT = "http://127.0.0.1:8767";
const PASSWORD = "person-kits-e2e-1";
const stamp = Date.now().toString(36);
const emailOf = (name: string) => `${name}.${stamp}@example.test`;
const SHOTS = process.env.BRAND_SHOTS;

const recording = process.env.RECORD_VIDEO
  ? { dir: "test-results/person-kits", size: { width: 1440, height: 900 } }
  : undefined;

async function signUp(browser: Browser, name: string, email: string): Promise<Page> {
  const context = await browser.newContext(
    recording ? { recordVideo: recording, viewport: recording.size } : {},
  );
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

/** A picture for the pull request, once the page's fade-in has settled. */
async function shoot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.describe.configure({ mode: "serial" });

let jordan: Page;
let maya: Page;

test.beforeAll(async ({ browser }) => {
  jordan = await signUp(browser, "Jordan Lee", emailOf("jordan"));
  await jordan.getByPlaceholder("Your company or channel").fill("Salt House");
  await jordan.getByRole("button", { name: "Create team" }).click();
  await expect(jordan.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await jordan.getByLabel("Main colour", { exact: true }).fill("#1D4ED8");
  await jordan.getByRole("button", { name: "Save and continue" }).click();
  await expect(jordan.getByRole("heading", { name: "Add your brand" })).toBeHidden();
  await jordan.goto("/settings/toolkit");
  await jordan.locator("#baseUrl").fill(TOOLKIT);
  await jordan.locator("#apiKey").fill("stand-in-key-1234");
  await jordan.getByRole("button", { name: "Test and connect" }).click();
  await expect(jordan.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  const [team] = await auth<{ id: string }[]>(jordan, "organization/list");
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

test("a teammate fills in My Brand Kit, on top of the team's", async () => {
  await maya.goto("/brand");
  await expect(maya.getByText("Uses your team's kit. Used when you pick Brand: Me.")).toBeVisible();
  await shoot(maya, "brand-page");
  await maya.getByRole("link", { name: /My Brand Kit/ }).click();
  await expect(maya).toHaveURL(/\/brand\/me$/);
  await expect(maya.getByRole("heading", { name: "My Brand Kit" })).toBeVisible();
  // Empty, it says what comes from the team, and the lower third uses her account name.
  await expect(maya.getByLabel("Name", { exact: true })).toHaveAttribute(
    "placeholder",
    "Maya Ortiz",
  );
  const preview = maya.getByRole("figure", { name: "Preview of my brand kit" });
  await expect(preview.locator("[data-lower-third]")).toContainText("Maya Ortiz");

  await maya.getByLabel("Title", { exact: true }).fill("Host");
  await maya.getByLabel("Accent colour", { exact: true }).fill("#F97316");
  await expect(preview.locator("[data-lower-third]")).toContainText("Host");
  await maya.getByRole("button", { name: "Save brand kit" }).click();
  await expect(maya.getByText("Saved").first()).toBeVisible();
  await maya.reload();
  await expect(maya.getByLabel("Title", { exact: true })).toHaveValue("Host");
  await expect(maya.getByLabel("Accent colour", { exact: true })).toHaveValue("#F97316");
  await shoot(maya, "my-brand-kit");

  // The team's kit is untouched.
  await jordan.goto("/brand/team");
  await expect(jordan.getByLabel("Accent colour", { exact: true })).toHaveValue("");
});

test("Brand: Me on an automation and on the files she sends", async () => {
  await jordan.goto("/automations");
  await jordan
    .getByLabel("Automation file to import")
    .setInputFiles("e2e/fixtures/upload-captions.automation.json");
  await expect(jordan).toHaveURL(/\/automations\/.+/);
  const path = new URL(jordan.url()).pathname;
  // On, so it runs on every upload by itself.
  await jordan.getByRole("switch").first().click();
  await expect(jordan.getByRole("switch").first()).toBeChecked();

  await maya.goto(path);
  const forPicker = maya.getByLabel("Who it's for");
  await expect(forPicker).toHaveText(/Your team/);
  await forPicker.click();
  await maya.getByRole("option", { name: "Me, in my brand kit" }).click();
  await expect(forPicker).toHaveText(/Me, in my brand kit/);
  await shoot(maya, "automation-brand-me");
  // Someone else sees whose kit it uses.
  await jordan.reload();
  await expect(jordan.getByLabel("Who it's for")).toHaveText(/Maya Ortiz, in their kit/);

  await maya.goto("/library");
  const brand = maya.getByLabel("Brand kit for these files");
  await expect(brand).toHaveText(/Team kit/);
  await brand.click();
  await maya.getByRole("option", { name: "Me, in my brand kit" }).click();
  await expect(brand).toHaveText(/Me, in my brand kit/);
  await shoot(maya, "upload-brand-me");
});
