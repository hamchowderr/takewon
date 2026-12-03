// What each site recording shows. A scene opens its first page, calls ready() once that page
// is drawn (the file starts there, on the whole window), then moves through the app at a
// pace a viewer can follow. `prepare` runs first, unrecorded, to load the same pages.
import { footageUrl } from "./app.mjs";
import { FOOTAGE } from "./demo.mjs";

/** Moves the pointer to an element and clicks it, the way a person would. */
async function press(page, locator, { pause = 700 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await page.waitForTimeout(250);
  await locator.click();
  await page.waitForTimeout(pause);
}

async function glide(page, pixels, steps = 20) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, pixels / steps);
    await page.waitForTimeout(40);
  }
}

const open =
  (path) =>
  async (page, { origin }) => {
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle").catch(() => {});
  };

/** Shows a frame from the video player instead of its empty first moment. */
async function showFrame(page, seconds) {
  // The player loads nothing until it is played, so load it and seek before the recording starts.
  await page.locator("video").first().waitFor({ timeout: 30_000 });
  await page.evaluate((at) => {
    const video = document.querySelector("video");
    if (!video) return;
    video.preload = "auto";
    video.load();
    video.currentTime = at;
  }, seconds);
  await page
    .waitForFunction(
      () => {
        const video = document.querySelector("video");
        return video !== null && video.readyState >= 2 && !video.seeking;
      },
      null,
      { timeout: 20_000, polling: 250 },
    )
    .catch(() => {});
}

const title = FOOTAGE[0].file.replace(/\.mp4$/, "");
const footage = (page, origin) => footageUrl(page, origin, title);
const carousel = (page, origin) => footageUrl(page, origin, `${title} carousel slides`);

export const SCENES = [
  {
    // Effects: one library of motion graphics, transitions, captions, looks, sounds,
    // edit styles and kits, Takewon's own beside the team's.
    name: "effects",
    prepare: open("/effects"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/effects`);
      await ready();
      await page.mouse.move(700, 420);
      await page.waitForTimeout(1500);
      for (const tab of ["Transitions", "Captions", "Looks", "Edit Styles", "Kits"]) {
        await press(page, page.getByRole("tab", { name: new RegExp(`^${tab}`) }), { pause: 1600 });
      }
      await glide(page, 360);
      await page.waitForTimeout(1500);
    },
  },
  {
    // Thumbnail kit: branded thumbnail choices made from the video, a row per platform.
    name: "thumbnails",
    prepare: async (page, { origin }) => {
      await page.goto(await footage(page, origin));
    },
    async run(page, { origin, ready }) {
      await page.goto(await footage(page, origin));
      await showFrame(page, 70);
      await ready();
      await page.mouse.move(820, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("tab", { name: "Thumbnails" }), { pause: 2200 });
      await glide(page, 420);
      await page.waitForTimeout(1800);
    },
  },
  {
    // Carousel kit: slides written from the video in the team's colours, swiped through,
    // with every slide and the PDF ready to download.
    name: "carousels",
    prepare: async (page, { origin }) => {
      await page.goto(await carousel(page, origin));
    },
    async run(page, { origin, ready }) {
      await page.goto(await carousel(page, origin));
      await page.getByRole("region", { name: "Carousel" }).waitFor({ timeout: 30_000 });
      // Start once every slide picture is drawn, not on the empty frame before it loads.
      await page.waitForFunction(
        () => {
          const imgs = [...document.querySelectorAll('[aria-label="Carousel"] img')];
          return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        },
        null,
        { timeout: 30_000, polling: 250 },
      );
      await page.waitForTimeout(500);
      await ready();
      await page.mouse.move(500, 420);
      await page.waitForTimeout(1500);
      const next = page.getByRole("button", { name: "Next slide" });
      for (let i = 0; i < 4; i++) await press(page, next, { pause: 1300 });
      await glide(page, 300);
      await page.waitForTimeout(600);
      await page.mouse.move(470, 640, { steps: 18 });
      await page.waitForTimeout(1800);
    },
  },
];
