import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, type Page, pick, test } from "./test";

// An agency fills a project's empty slot by running an automation on another of the
// project's files, such as the full episode, straight from the slot. SHOTS=dir saves a
// screenshot of each screen.

const agency = CUSTOMER_TYPES.find((type) => type.id === "agency")!;
const SHOTS = process.env.SHOTS;
const FILES = "http://127.0.0.1:8766";

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test(
  "an agency runs an automation from an empty slot of a project",
  { tag: tagsFor(agency) },
  async ({ page }) => {
    test.setTimeout(240_000);
    await setUpAs(page, agency);

    await page.goto("/automations/new");
    await page.getByLabel("Find a ready-made automation").fill("every shape");
    await page.getByText("Every Shape From One Upload", { exact: true }).click();
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

    await page.goto("/projects/new");
    await page.getByLabel("Name", { exact: true }).fill("Episode 12");
    await page.getByRole("button", { name: "Make project" }).click();
    await expect(page).toHaveURL(/\/projects\/[a-z0-9]+$/, { timeout: 30_000 });

    // An empty slot with nothing in the project yet says what to do first.
    const toDo = page.getByRole("region", { name: "To do" });
    await toDo.getByRole("button", { name: "Short 1 No file", exact: true }).click();
    const short = page.getByRole("region", { name: "Slot Short 1" });
    await expect(short.getByText(/Put a file in one of this project's slots first/)).toBeVisible();
    await short.getByRole("button", { name: "Close slot" }).click();

    // With the episode in, the empty short runs an automation on it.
    await toDo.getByRole("button", { name: /Full episode/ }).click();
    const episode = page.getByRole("region", { name: "Slot Full episode" });
    await episode.getByLabel("File link", { exact: true }).fill(`${FILES}/episode-12.mp4`);
    await episode.getByRole("button", { name: "Add" }).click();
    await expect(episode.getByLabel("Status", { exact: true })).toContainText("In review");
    await episode.getByRole("button", { name: "Close slot" }).click();

    await toDo.getByRole("button", { name: "Short 1 No file", exact: true }).click();
    const run = short.getByRole("region", { name: "Run an automation" });
    await expect(run.getByRole("heading", { name: "Run an automation to fill it" })).toBeVisible();
    await expect(run.getByLabel("Start from", { exact: true })).toContainText("Full episode");
    await pick(run.getByLabel("Automation", { exact: true }), "Every Shape From One Upload");
    await shot(page, "Run From An Empty Slot");
    await run.getByRole("button", { name: "Run" }).click();
    await expect(page.getByText("Every Shape From One Upload is running")).toBeVisible();
  },
);
