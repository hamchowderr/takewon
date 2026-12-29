import { execSync } from "node:child_process";

import { expect, test } from "./test";
import { makeFromTemplate } from "./templates";

// Carousels in a real browser: the ready-made automation and its look picker, then a
// carousel drawn from slides written as text (as the agent and MCP clients draw them) on
// the stand-in toolkit, swiped through on its file page with its PDF and zip, and drawn
// again with Edit Slides.

const stamp = Date.now().toString(36);
const TOOLKIT = "http://127.0.0.1:8767";
const SHOTS = process.env.SHOTS;

const SLIDES = [
  "Hook: Five habits that doubled my output",
  "Swipe to see them",
  "",
  "List: The habits",
  "- Plan the night before",
  "- One task at a time",
  "",
  "Number: 73%",
  "of people check email first thing",
  "",
  "CTA: Follow for more",
].join("\n");

test("a carousel is picked, drawn, swiped through and drawn again", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ana Ruiz");
  await page.locator("#email").fill(`ana.${stamp}@example.test`);
  await page.locator("#password").fill("carousel-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Ruiz Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // The ready-made: its step shows the six looks as pictures.
  await page.goto("/automations/new");
  await page.getByLabel("Find a ready-made automation").fill("carousel");
  await page.getByText("Carousel From A Video", { exact: true }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.locator(".react-flow__node-step").first().click();
  const looks = page.getByRole("radiogroup", { name: "Layout" });
  await expect(looks.getByRole("radio")).toHaveCount(6);
  await expect(looks.getByRole("radio", { name: /Headline/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await looks.getByRole("radio", { name: /Magazine/ }).click();
  await expect(looks.getByRole("radio", { name: /Magazine/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByText(/serif headline and a thin rule/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Carousel Step.png` });

  // A carousel drawn from text, from an upload in the library, as the agent draws one.
  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });
  // The upload itself, by its page: its transcript files join the library just after it.
  await page
    .getByLabel(/^Open V\d+ clip$/)
    .first()
    .click();
  await expect(page).toHaveURL(/\/library\/[a-z0-9]+$/);
  const uploadId = new URL(page.url()).pathname.split("/").pop()!;
  const upload = execSync("npx convex data libraryItems --limit 50 --order desc --format jsonl", {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { _id: string; organizationId: string; createdBy: string })
    .find((item) => item._id === uploadId)!;
  expect(upload).toBeTruthy();
  execSync(
    `npx convex run style/carousels:makeAs '${JSON.stringify({
      organizationId: upload.organizationId,
      userId: upload.createdBy,
      slides: SLIDES,
      fromItemId: upload._id,
      handle: "@anaruiz",
    }).replaceAll("'", "'\\''")}'`,
    { stdio: "pipe" },
  );

  // Each slide, the PDF and the zip join the library, made from the upload.
  await page.goto(`/library/${upload._id}`);
  await page.getByRole("tab", { name: /Made from this/ }).click({ timeout: 30_000 });
  const firstSlide = page.getByLabel(/^Open I\d+ clip carousel slide 1$/);
  await expect(firstSlide).toBeVisible({ timeout: 30_000 });
  await firstSlide.click();
  await expect(page).toHaveURL(/\/library\//);
  const carousel = page.getByRole("region", { name: "Carousel" });
  await expect(carousel.getByTestId("carousel-slide")).toHaveCount(4);
  await expect(carousel.getByText("Slide 1 of 4")).toBeVisible();
  await expect(carousel.getByRole("link", { name: "Download PDF" })).toHaveAttribute(
    "href",
    /_carousel\.pdf/,
  );
  await expect(carousel.getByRole("link", { name: "Download All Slides" })).toHaveAttribute(
    "href",
    /_slides\.zip/,
  );
  await carousel.getByRole("button", { name: /next slide/i }).click();
  await expect(carousel.getByText("Slide 2 of 4")).toBeVisible();
  await carousel.getByRole("tab", { name: "Slide 4" }).click();
  await expect(carousel.getByText("Slide 4 of 4")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Carousel File Page.png` });

  // Edit Slides: the words as written, a look picked, drawn again beside it.
  await carousel.getByRole("button", { name: "Edit Slides" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Slides" });
  await expect(dialog.getByLabel("Slides")).toHaveValue(/Hook: Five habits/);
  await expect(dialog.getByText(/4 slides\./)).toBeVisible();
  await dialog.getByLabel("Slides").fill("List: Nothing in it");
  await expect(dialog.getByText(/is a list with no points/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Draw Again" })).toBeDisabled();
  await dialog
    .getByLabel("Slides")
    .fill("Hook: Two habits\n\nPlan the night before\n\nCTA: Follow for more");
  await dialog.getByRole("radio", { name: /Notebook/ }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Edit Slides.png` });
  await dialog.getByRole("button", { name: "Draw Again" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText(/Drawn again as I\d+/)).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Carousel" }).getByTestId("carousel-slide"),
  ).toHaveCount(3);
});
