import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// Where the Add step button at the top of the canvas puts a new step: after the step that
// is chosen, or after the step the automation ends on when none is, never back on the
// trigger, where it would work on the raw upload.

const agency = CUSTOMER_TYPES.find((type) => type.id === "agency")!;
// SHOTS=<folder> keeps screenshots of each state for the pull request.
const shots = process.env.SHOTS;

async function shoot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

async function pickStep(page: Page, title: string) {
  await page.getByLabel("Search steps").fill(title);
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: title, exact: true })
    .click();
}

/** Clicks empty canvas, which closes the open step so none is chosen. */
async function clickEmptyCanvas(page: Page) {
  const pane = page.locator(".react-flow__pane");
  const box = (await pane.boundingBox())!;
  await pane.click({ position: { x: 20, y: box.height - 20 } });
  await expect(page.locator(".react-flow__node-step.selected")).toHaveCount(0);
}

async function stepIds(page: Page) {
  return page
    .locator(".react-flow__node-step [data-node]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node")!));
}

/** Every line into a step, by where it comes from. */
async function linesInto(page: Page, id: string) {
  const lines = await page
    .locator("[data-line]")
    .evaluateAll((all) => all.map((line) => line.getAttribute("data-line")!));
  return lines.filter((line) => line.endsWith(`>${id}`)).map((line) => line.split(">")[0]);
}

test(
  "Add step at the top puts the step after the chosen step, or after the last one",
  { tag: tagsFor(agency) },
  async ({ page }) => {
    await setUpAs(page, agency);
    await page.goto("/automations");
    await page.getByRole("link", { name: "New automation", exact: true }).click();
    await page.getByRole("button", { name: "Empty canvas" }).first().click();
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    await page.getByLabel("Automation name").fill("Client Captions");

    // An empty automation: the first step comes straight after the trigger.
    await page.getByRole("button", { name: "Add step", exact: true }).click();
    await pickStep(page, "Trim video");
    await page.getByRole("button", { name: "Add a step after Trim video" }).click();
    await pickStep(page, "Caption video");
    await expect(page.locator(".react-flow__node-step")).toHaveCount(2);
    const [trim, caption] = await stepIds(page);

    // Nothing chosen: the new step carries on from the last step, Caption video.
    await clickEmptyCanvas(page);
    await page.getByRole("button", { name: "Add step", exact: true }).click();
    await pickStep(page, "Crop to vertical");
    await expect(page.locator(".react-flow__node-step")).toHaveCount(3);
    const crop = (await stepIds(page)).find((id) => id !== trim && id !== caption)!;
    await expect.poll(() => linesInto(page, crop)).toEqual([caption]);
    await clickEmptyCanvas(page);
    await page.waitForTimeout(500);
    await shoot(page, "1 Added After The Last Step");

    // A chosen step: the new step carries on from that one instead.
    await page.locator(`[data-node="${trim}"]`).click();
    await page.getByRole("button", { name: "Add step", exact: true }).click();
    await pickStep(page, "Add a logo");
    await expect(page.locator(".react-flow__node-step")).toHaveCount(4);
    const audio = (await stepIds(page)).find((id) => ![trim, caption, crop].includes(id))!;
    await expect.poll(() => linesInto(page, audio)).toEqual([trim]);
    await clickEmptyCanvas(page);
    await page.waitForTimeout(500);
    await shoot(page, "2 Added After The Chosen Step");
  },
);
