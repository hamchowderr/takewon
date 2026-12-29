import { expect, type Page } from "@playwright/test";

// The customer types takewon is made for, as test profiles. Each browser test that follows
// one of them sets its team up the way that customer would and is tagged with the type
// (`@agency`, `@podcast`, ...), so `pnpm test:e2e --grep @coach` runs one type's tests.

const TOOLKIT = "http://127.0.0.1:8767";

type CustomerType = {
  /** The tag: `@<id>`. */
  id: string;
  /** Who it is, for the test's title. */
  who: string;
  person: string;
  team: string;
  /** What they pick under "What Do You Make?", as the tiles read. */
  makes: string[];
  /** Where they post, as the tiles read; clips are made for the first. */
  posts: string[];
  /** The ready-mades setting up suggests for them, in order. */
  suggested: string[];
};

export const CUSTOMER_TYPES: CustomerType[] = [
  {
    id: "agency",
    who: "a small editing agency",
    person: "Maya Brooks",
    team: "Northside Edit Co",
    makes: ["Podcast", "Client Work"],
    posts: ["TikTok", "Instagram", "YouTube"],
    suggested: [
      "Podcast Master And Transcript",
      "Clips That Follow The Speaker",
      "Every Shape From One Upload",
    ],
  },
  {
    id: "podcast",
    who: "a video podcaster",
    person: "Leo Park",
    team: "The Long Table Podcast",
    makes: ["Podcast"],
    posts: ["YouTube", "TikTok", "Instagram"],
    suggested: ["Podcast Master And Transcript", "Clips That Follow The Speaker"],
  },
  {
    id: "coach",
    who: "a coach selling courses",
    person: "Dana Reyes",
    team: "Clear Path Coaching",
    makes: ["Coaching or Courses", "Entrepreneurs"],
    posts: ["Instagram", "LinkedIn", "YouTube"],
    suggested: ["Coaching Session Pack", "Caption Every New Upload"],
  },
  {
    id: "webinar",
    who: "a B2B team that runs webinars",
    person: "Priya Shah",
    team: "Brightline Marketing",
    makes: ["Talks and Webinars", "Business Videos"],
    posts: ["LinkedIn", "YouTube", "X"],
    suggested: ["Webinar Highlights", "Captioned Video With Your Logo"],
  },
  {
    id: "builder",
    who: "an automation builder setting up for clients",
    person: "Omar Haddad",
    team: "Flowcraft Automations",
    makes: ["Client Work", "Business Videos"],
    posts: ["YouTube", "LinkedIn"],
    suggested: ["Every Shape From One Upload", "Captioned Video With Your Logo"],
  },
  {
    id: "selfhost",
    who: "a creator running their own copy",
    person: "Kim Tran",
    team: "Home Studio",
    makes: ["Entrepreneurs"],
    posts: ["YouTube", "TikTok"],
    suggested: ["Clips That Follow The Speaker"],
  },
  {
    id: "ugc",
    who: "a UGC ad team",
    person: "Jess Moreno",
    team: "Spark UGC Studio",
    makes: ["Client Work"],
    posts: ["TikTok", "Instagram", "Facebook"],
    suggested: ["Every Shape From One Upload"],
  },
];

/** The tags for one customer type's tests. */
export function tagsFor(type: CustomerType) {
  return ["@customer-type", `@${type.id}`];
}

/**
 * Signs up as this customer type and sets the team up through the real screens: team,
 * toolkit (the stand-in), what they make and where they post. Stops on the suggestions,
 * so the test checks what was offered before adding them.
 */
export async function setUpAs(page: Page, type: CustomerType) {
  const stamp = `${type.id}.${Date.now().toString(36)}`;
  await page.goto("/sign-up");
  await page.locator("#name").fill(type.person);
  await page.locator("#email").fill(`${stamp}@example.test`);
  await page.locator("#password").fill("customer-type-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(type.team);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Skip for now" }).click();
  // The questions about the business can wait (e2e/content-goals.spec.ts answers them).
  await page.getByRole("button", { name: "Skip these questions" }).click();

  await expect(page.getByRole("heading", { name: "What Do You Make?" })).toBeVisible();
  const makes = page.getByRole("group", { name: "What you make" });
  for (const kind of type.makes) {
    await makes.getByRole("button", { name: new RegExp(`^${escape(kind)}`) }).click();
  }
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Where do you post?" })).toBeVisible();
  const posts = page.getByRole("group", { name: "Where you post" });
  for (const app of type.posts) {
    await posts.getByRole("button", { name: app, exact: true }).click();
  }
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Suggest these on your uploads" })).toBeVisible();
}

/** Whether the page scrolls sideways at this width. */
export async function scrollsSideways(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  return page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1);
}

export function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
