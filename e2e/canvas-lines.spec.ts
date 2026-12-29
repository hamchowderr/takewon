import type { Locator } from "@playwright/test";

import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// The lines between steps on the automation canvas, in a real browser: pointing at one
// offers to put a step there or to remove it, and a line back to a step on the left goes
// around the steps instead of through them.

const stamp = Date.now().toString(36);
// SHOTS=<folder> keeps screenshots of each state for the pull request.
const shots = process.env.SHOTS;
/** The toolkit stand-in (e2e/stand-ins.mjs). */
const TOOLKIT = "http://127.0.0.1:8767";

async function shoot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** A tile's box once it has stopped moving: the canvas glides into place after a change. */
async function steady(tile: Locator) {
  let last = "";
  for (;;) {
    const box = (await tile.boundingBox())!;
    const now = JSON.stringify(box);
    if (now === last) return box;
    last = now;
    await tile.page().waitForTimeout(250);
  }
}

async function pickStep(page: Page, title: string) {
  await page.getByLabel("Search steps").fill(title);
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: title, exact: true })
    .click();
}

/** Puts the pointer on the middle of a line, as a person would, once the canvas is still. */
async function pointAt(page: Page, from: string, to: string) {
  await page.waitForTimeout(800);
  const line = page.locator(`[data-line="${from}>${to}"] path.react-flow__edge-interaction`);
  const length = await line.evaluate((path) => (path as SVGPathElement).getTotalLength());
  const point = await line.evaluate((path, at) => {
    const p = (path as SVGPathElement).getPointAtLength(at);
    const m = (path as SVGPathElement).getScreenCTM()!;
    return { x: p.x * m.a + m.e, y: p.y * m.d + m.f };
  }, length / 2);
  await page.mouse.move(point.x, point.y);
}

async function stepIds(page: Page) {
  return page
    .locator(".react-flow__node-step [data-node]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node")!));
}

test("a line offers to add a step on it or to remove it, and goes around steps", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Lena Ortiz");
  await page.locator("#email").fill(`lena.lines.${stamp}@example.test`);
  await page.locator("#password").fill("canvas-lines-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Line Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByLabel("Automation name").fill("Lines");

  await page.getByRole("button", { name: "Add step" }).click();
  await pickStep(page, "Caption video");
  await page.getByRole("button", { name: "Add a step after Caption video" }).click();
  await pickStep(page, "Trim video");
  await expect(page.locator(".react-flow__node-step")).toHaveCount(2);
  const [caption, trim] = await stepIds(page);

  // Nothing sits on a line until the pointer is on it.
  await page.mouse.click(5, 5);
  await expect(page.getByRole("button", { name: "Add a step here" })).toHaveCount(0);
  await shoot(page, "1 Lines");

  await pointAt(page, caption, trim);
  const toolbar = page.getByRole("group", { name: /^Line from / });
  await expect(toolbar).toBeVisible();
  await shoot(page, "2 Pointing At A Line");

  // The pointer can move from the line onto its buttons.
  const add = (await toolbar.getByRole("button", { name: "Add a step here" }).boundingBox())!;
  await page.mouse.move(add.x + add.width / 2, add.y + add.height / 2, { steps: 4 });
  // Past the moment the line's buttons would have gone, had the pointer been on neither.
  await page.waitForTimeout(600);
  await toolbar.getByRole("button", { name: "Add a step here" }).click();
  await pickStep(page, "Crop to vertical");
  await expect(page.locator(".react-flow__node-step")).toHaveCount(3);
  const crop = (await stepIds(page)).find((id) => id !== caption && id !== trim)!;
  await expect(page.locator(`[data-line="${caption}>${crop}"]`)).toHaveCount(1);
  await expect(page.locator(`[data-line="${crop}>${trim}"]`)).toHaveCount(1);
  await expect(page.locator(`[data-line="${caption}>${trim}"]`)).toHaveCount(0);

  // Removing a line takes it away and nothing else.
  await page.mouse.click(5, 5);
  await pointAt(page, crop, trim);
  await toolbar.getByRole("button", { name: "Remove this line" }).click();
  await expect(page.locator(`[data-line="${crop}>${trim}"]`)).toHaveCount(0);
  await expect(page.locator(".react-flow__node-step")).toHaveCount(3);

  // Trim goes to the left of Crop, then Crop leads to it: the line goes below them.
  // The canvas fits itself around the steps after a change, so the drag is checked and
  // tried again until Trim is clear of Crop on the left.
  const cropTile = page.locator(`[data-node="${crop}"]`);
  const trimTile = page.locator(`[data-node="${trim}"]`);
  for (let tries = 0; tries < 4; tries += 1) {
    const cropBox = await steady(cropTile);
    const trimBox = await steady(trimTile);
    if (trimBox.x + trimBox.width < cropBox.x - 40) break;
    await page.mouse.move(trimBox.x + trimBox.width / 2, trimBox.y + trimBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cropBox.x - 120, cropBox.y + 200, { steps: 12 });
    await page.mouse.up();
  }
  const out = page.locator(`[data-node="${crop}"] .react-flow__handle.source`).first();
  const into = page.locator(`[data-node="${trim}"] .react-flow__handle.target`);
  // Dragged by hand in small moves, so React Flow sees a connection being drawn.
  const from = (await out.boundingBox())!;
  const to = (await into.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
  const back = page.locator(`[data-line="${crop}>${trim}"] path.react-flow__edge-path`);
  await expect(back).toHaveCount(2);
  const lowest = Math.max(
    ...(await page
      .locator(".react-flow__node-step")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))),
  );
  const bottom = await back.evaluateAll((paths) =>
    Math.max(...paths.map((path) => path.getBoundingClientRect().bottom)),
  );
  expect(bottom).toBeGreaterThan(lowest);
  await page.mouse.click(5, 5);
  await shoot(page, "3 Line Back To A Step On The Left");
  if (shots) {
    // The same canvas in dark mode, as a person's look draws it (the .dark class).
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await pointAt(page, caption, crop);
    await shoot(page, "4 Dark");
  }
});

/** Drags with the mouse in small moves, as a person does, so React Flow sees a drag. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 15 });
  await page.mouse.up();
}

function middle(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("the canvas moves like n8n's: snapping lines, line ends that move, no loops", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Varga");
  await page.locator("#email").fill(`ines.canvas-feel.${stamp}@example.test`);
  await page.locator("#password").fill("canvas-feel-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Varga Edits");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Add step" }).click();
  await pickStep(page, "Caption video");
  await page.getByRole("button", { name: "Add a step after Caption video" }).click();
  await pickStep(page, "Trim video");
  await page.getByRole("button", { name: "Add a step after Trim video" }).click();
  await pickStep(page, "Crop to vertical");
  await expect(page.locator(".react-flow__node-step")).toHaveCount(3);
  const [a, b, c] = await stepIds(page);
  await page.mouse.click(5, 5);
  const line = (from: string, to: string) => page.locator(`[data-line="${from}>${to}"]`);
  const handle = (id: string, kind: "source" | "target") =>
    page.locator(`[data-node="${id}"] .react-flow__handle.${kind}`).first();
  await steady(page.locator(`[data-node="${c}"]`));

  // Scrolling moves around the canvas without zooming.
  const viewport = page.locator(".react-flow__viewport");
  const before = await viewport.evaluate((el) => getComputedStyle(el).transform);
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  await page.mouse.move(pane.x + 40, pane.y + 40);
  await page.mouse.wheel(0, 120);
  await expect
    .poll(() => viewport.evaluate((el) => getComputedStyle(el).transform))
    .not.toBe(before);
  const scale = (transform: string) => transform.split(/[(,]/)[1];
  expect(scale(await viewport.evaluate((el) => getComputedStyle(el).transform))).toBe(
    scale(before),
  );

  // A line's end dragged onto another step moves the line there.
  await page.mouse.move(5, 5);
  await steady(page.locator(`[data-node="${c}"]`));
  const end = page
    .locator(".react-flow__edge", { has: line(a, b) })
    .locator(".react-flow__edgeupdater-target");
  await drag(page, middle((await end.boundingBox())!), middle(await steady(handle(c, "target"))));
  await expect(line(a, c)).toHaveCount(1);
  await expect(line(a, b)).toHaveCount(0);
  await expect(line(b, c)).toHaveCount(1);

  // A line let go of near a step, not right on its point, still joins it.
  await page.mouse.click(5, 5);
  const into = await steady(handle(b, "target"));
  await drag(page, middle(await steady(handle(a, "source"))), {
    x: into.x + into.width / 2 - 40,
    y: into.y + into.height / 2 + 20,
  });
  await expect(line(a, b)).toHaveCount(1);
  await expect(page.getByRole("complementary", { name: "Steps you can add" })).toHaveCount(0);

  // A line back round in a loop is not drawn, and nothing opens.
  await page.mouse.click(5, 5);
  await drag(
    page,
    middle(await steady(handle(c, "source"))),
    middle(await steady(handle(a, "target"))),
  );
  await expect(line(c, a)).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Steps you can add" })).toHaveCount(0);

  // A dragged step lands on the dots.
  const tile = page.locator(`[data-node="${b}"]`);
  const where = () =>
    page.locator(".react-flow__node-step", { has: tile }).evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { x: m.e, y: m.f };
    });
  const was = await where();
  // The canvas glides into place after a change, so the drag is tried again until it lands.
  for (let tries = 0; tries < 3; tries += 1) {
    const box = await steady(tile);
    await drag(page, middle(box), {
      x: box.x + box.width / 2 + 33,
      y: box.y + box.height / 2 + 87,
    });
    await page.waitForTimeout(300);
    if (JSON.stringify(await where()) !== JSON.stringify(was)) break;
  }
  await expect.poll(where).not.toEqual(was);
  const now = await where();
  expect(Math.abs(now.x % 20)).toBe(0);
  expect(Math.abs(now.y % 20)).toBe(0);
  await shoot(page, "7 Snapped To The Dots");
});

test("on a run, lines show where files went and which step is working", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Omar Haddad");
  await page.locator("#email").fill(`omar.run-lines.${stamp}@example.test`);
  await page.locator("#password").fill("canvas-run-lines-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Haddad Cuts");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByLabel("Automation name").fill("Run Lines");
  await page.getByRole("button", { name: "Add step" }).click();
  await pickStep(page, "Trim video");
  await page.getByRole("button", { name: "Add a step after Trim video" }).click();
  await pickStep(page, "Trim video");
  await expect(page.locator(".react-flow__node-step")).toHaveCount(2);

  // The toolkit holds the first trim, so the run can be seen while it works.
  await page.request.post(`${TOOLKIT}/__stand-in/hold`, { data: { path: "/v1/video/trim" } });
  await page.getByRole("button", { name: "Run now" }).click();
  await page.getByLabel("Choose a file").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page).toHaveURL(/\/runs\/[a-z0-9]+$/, { timeout: 30_000 });

  // While a step works, the line into it carries a moving dot.
  const dot = page.locator("circle[data-dot]");
  await expect(dot).toHaveCount(1, { timeout: 30_000 });
  // The dot moves: it is caught, once the page has faded in, where the line's file count
  // is not in front of it.
  await page.waitForTimeout(1000);
  const label = (await page.getByText("1 file").first().boundingBox())!;
  await expect
    .poll(async () => {
      const at = (await dot.boundingBox())!;
      return at.x + at.width < label.x - 8 || at.x > label.x + label.width + 8;
    })
    .toBe(true);
  await shoot(page, "5 Run With A Step Working");
  await page.request.post(`${TOOLKIT}/__stand-in/hold`, { data: { path: null } });

  // Once it is done, the lines files went along are green with their count, and no dot moves.
  await expect(page.getByText("1 file").first()).toBeVisible({ timeout: 60_000 });
  await expect(dot).toHaveCount(0, { timeout: 60_000 });
  const strokes = await page
    .locator(".react-flow__edge path.react-flow__edge-path")
    .evaluateAll((paths) => paths.map((path) => (path as SVGPathElement).style.stroke));
  expect(strokes.filter((stroke) => stroke.includes("emerald")).length).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await shoot(page, "6 Finished Run");
});
