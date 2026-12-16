// What each site recording shows. A scene opens its first page, calls ready() once that page
// is drawn (the file starts there, on the whole window), then moves through the app at a
// pace a viewer can follow. `prepare` runs first, unrecorded, to load the same pages.
import { settled } from "./app.mjs";
import { TEAM } from "./demo.mjs";
import {
  automationsNamed,
  CLIP,
  CLIP_FOLDER,
  clipRuns,
  deleteAutomation,
  drag,
  glide,
  liveAddresses,
  open,
  openAutomation,
  POSTS,
  press,
  resetCalendar,
  resetFiles,
  runFinishes,
  SCHEDULED,
  shortClip,
  TEASER,
  TEMPLATE,
  unschedule,
} from "./scene-helpers.mjs";
import { LATER_SCENES } from "./scenes-later.mjs";

let madeFromTemplate = "";

/** Leaves one Clips For Social, the demo's own, which is on. */
async function removeTemplateCopies(page, origin) {
  const copies = (await automationsNamed(page, origin, TEMPLATE)).filter((each) => !each.on);
  const all = await automationsNamed(page, origin, TEMPLATE);
  for (const { href } of all.length > 1 ? copies : []) await deleteAutomation(page, origin, href);
  if (madeFromTemplate) {
    const still = await automationsNamed(page, origin, TEMPLATE);
    if (still.some((each) => each.href === madeFromTemplate))
      await deleteAutomation(page, origin, madeFromTemplate);
  }
}

let earlierRuns = [];

export const SCENES = [
  {
    // Hero, "It Runs by Itself": a new upload starts Clips For Social, and each step lights
    // up as it finishes, with nobody at the desk.
    name: "live-run",
    prepare: async (page, { origin }) => {
      shortClip();
      await open("/library")(page, { origin });
      await open("/runs")(page, { origin });
      earlierRuns = await clipRuns(page);
    },
    async run(page, { origin, ready, mark }) {
      const clip = shortClip();
      await page.goto(`${origin}/library`);
      const count = page.getByText(/^\d+ files$/).first();
      await count.waitFor({ timeout: 30_000 });
      const before = parseInt(await count.innerText(), 10);
      await ready();
      await page.mouse.move(700, 300);
      await page.waitForTimeout(1000);
      // The pointer goes to Upload; the file goes straight into the page's file input, since a
      // recording can't show the computer's own file picker anyway.
      const upload = page.getByRole("button", { name: "Upload", exact: true }).first();
      const box = await upload.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(600);
      await page.getByLabel("Choose files to upload").setInputFiles(clip);
      // Repeat uploads are named "Crew interview (2)" and so on, so the count tells it arrived.
      await page
        .getByText(`${before + 1} files`)
        .first()
        .waitFor({ timeout: 300_000 });
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("link", { name: "Runs", exact: true }).first(), {
        pause: 400,
      });
      await settled(page);
      // This upload's run: the newest Clips For Social run that was not there before.
      let fresh = "";
      for (let i = 0; i < 120 && !fresh; i++) {
        fresh = (await clipRuns(page)).find((href) => !earlierRuns.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The upload's Clips For Social run never showed on Runs.");
      await page.waitForTimeout(600);
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      // The Runs card starts here, on the run as it works.
      mark("runs");
      await page.waitForTimeout(1200);
      await runFinishes(page, 600_000);
      await page.waitForTimeout(2500);
    },
  },
  {
    // Hero, "Recently Made": every file the automations made, grouped by the run that made it.
    // Plays the newest captioned clip, opens what was made along the way, points at its run.
    name: "recently-made",
    prepare: open("/library"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/library`);
      await ready();
      await page.mouse.move(640, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("tab", { name: "Recently Made" }), { pause: 1200 });
      await settled(page);
      const video = page.locator("video").first();
      await video.waitFor({ timeout: 30_000 });
      await press(page, video, { pause: 4500 });
      const seeRun = page.getByText("See the run").first();
      const box = await seeRun.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(1500);
      await press(page, page.getByText(/^Made along the way/).first(), { pause: 1200 });
      await glide(page, 320);
      await page.waitForTimeout(2000);
    },
  },
  {
    // Feature card "MCP": the server address and the steps for each AI app.
    name: "mcp",
    prepare: open("/settings/integrations/mcp"),
    async run(page, { origin, ready }) {
      await liveAddresses(page);
      await page.goto(`${origin}/settings/integrations/mcp`);
      await page.getByRole("tab", { name: "Claude", exact: true }).waitFor({ timeout: 30_000 });
      await ready();
      await page.mouse.move(700, 320);
      await page.waitForTimeout(1500);
      for (const app of ["ChatGPT", "Cursor", "Claude Code", "n8n", "Other Apps"]) {
        await press(page, page.getByRole("tab", { name: app, exact: true }), { pause: 1700 });
      }
      await press(page, page.getByRole("tab", { name: "Claude", exact: true }), { pause: 1500 });
      await glide(page, 300);
      await page.waitForTimeout(1500);
    },
  },
  {
    // Feature card "Brand": the team's brand kit is set once, then an Add a logo step
    // shows the logo is handled for it.
    name: "brand",
    prepare: async (page, { origin }) => {
      await open("/brand")(page, { origin });
      await open("/automations")(page, { origin });
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/brand`);
      await ready();
      await page.mouse.move(600, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByText(TEAM.name).last(), { pause: 1500 });
      await settled(page);
      await glide(page, 500, 30);
      await page.waitForTimeout(1200);
      await glide(page, 500, 30);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("link", { name: "Automations", exact: true }).first(), {
        pause: 800,
      });
      await settled(page);
      await press(page, page.getByText("Brand Every Clip", { exact: true }).first(), {
        pause: 1500,
      });
      await settled(page);
      await press(page, page.locator(".react-flow__node", { hasText: "Add a logo" }), {
        pause: 2500,
      });
      await glide(page, 200);
      await page.waitForTimeout(2000);
    },
  },
  {
    // Feature card "Library": what was said is searchable; the result opens the video at that
    // moment, then it gets five stars and two tags.
    name: "library",
    prepare: open("/library"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/library`);
      await ready();
      const search = page.getByPlaceholder(/Search what was said/);
      await press(page, search, { pause: 300 });
      await search.pressSequentially("oceanography", { delay: 90 });
      await page.waitForTimeout(2500);
      await press(page, page.locator('a[href*="?q=oceanography"]').first(), { pause: 2500 });
      await settled(page);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("tab", { name: "Details" }), { pause: 1000 });
      await press(page, page.getByRole("radio", { name: "5 stars" }), { pause: 1000 });
      const tag = page.getByPlaceholder("Add a tag and press Enter");
      for (const word of ["crew", "science"]) {
        await press(page, tag, { pause: 200 });
        await tag.pressSequentially(word, { delay: 90 });
        await tag.press("Enter");
        await page.waitForTimeout(900);
      }
      await page.waitForTimeout(1800);
    },
  },
  {
    // Feature card "Files": a TikTok folder is made beside the finished clips, a captioned
    // clip is renamed and moved into it.
    name: "files",
    async prepare(page, { origin }) {
      await resetFiles(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(origin + CLIP_FOLDER);
      await settled(page);
      await page.locator("tr", { hasText: CLIP }).waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "New folder" }), { pause: 800 });
      const name = page.getByRole("dialog").locator("input");
      await name.pressSequentially("TikTok", { delay: 110 });
      await press(page, page.getByRole("button", { name: "Create folder" }), { pause: 600 });
      await page.locator("tr", { hasText: "TikTok" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1000);
      const row = page.locator("tr", { hasText: CLIP });
      await press(page, row.getByRole("button").last(), { pause: 600 });
      await press(page, page.getByRole("menuitem", { name: "Rename" }), { pause: 700 });
      const rename = page.getByRole("dialog").locator("input");
      await rename.press("ControlOrMeta+a");
      // The extension stays as it is; only the name is typed.
      await rename.pressSequentially(TEASER.replace(/\.mp4$/, ""), { delay: 70 });
      await press(
        page,
        page.getByRole("dialog").getByRole("button", { name: "Rename", exact: true }),
        {
          pause: 1800,
        },
      );
      const teaser = page.locator("tr", { hasText: TEASER });
      await press(page, teaser.getByRole("button").last(), { pause: 600 });
      await press(page, page.getByRole("menuitem", { name: "Move to…" }), { pause: 900 });
      const move = page.getByRole("dialog");
      await move.getByRole("button", { name: "TikTok" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(700);
      await press(page, move.getByRole("button", { name: "TikTok" }), { pause: 1000 });
      await press(page, move.getByRole("button", { name: /^Move to TikTok/ }), { pause: 600 });
      await page.locator("tr", { hasText: TEASER }).waitFor({ state: "detached", timeout: 20_000 });
      await page.waitForTimeout(900);
      const folder = page.locator("tr", { hasText: "TikTok" }).getByText("TikTok");
      const box = await folder.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(300);
      await folder.dblclick();
      await page.locator("tr", { hasText: TEASER }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(2500);
    },
  },
  {
    // Feature card "Calendar": a repeating Monday slot for Instagram is added, two posts are
    // queued into the next free slots, one is dragged to Wednesday, and the week view opens.
    name: "calendar",
    async prepare(page, { origin }) {
      await resetCalendar(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/calendar`);
      await settled(page);
      await page.getByRole("button", { name: "Repeating Slots" }).waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "Repeating Slots" }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: "Add Slot" }), { pause: 1800 });
      await press(page, page.getByRole("button", { name: "Not Scheduled" }), { pause: 900 });
      for (const name of POSTS) {
        await press(page, page.getByRole("button", { name: "Add Post" }), { pause: 800 });
        const field = page.getByPlaceholder("Episode 12 teaser");
        await press(page, field, { pause: 200 });
        await field.pressSequentially(name, { delay: 60 });
        await press(page, page.locator("main").getByRole("button", { name: "Add Post" }).last(), {
          pause: 600,
        });
        await page.locator('[data-entry="post"]', { hasText: name }).waitFor({ timeout: 15_000 });
        await page.waitForTimeout(1000);
        await press(page, page.locator("main").getByRole("button", { name: "Back" }), {
          pause: 700,
        });
      }
      // Move the second post from its Monday to the Wednesday of the same week.
      const post = page.locator('[data-entry="post"]', { hasText: POSTS[1] });
      const day = await post.evaluate((e) => e.closest("[data-day]").getAttribute("data-day"));
      const wednesday = new Date(`${day}T12:00:00Z`);
      wednesday.setUTCDate(wednesday.getUTCDate() + 2);
      const target = page.locator(`[data-day="${wednesday.toISOString().slice(0, 10)}"]`);
      await drag(page, post, target);
      await target.locator('[data-entry="post"]').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Week", exact: true }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: /next/i }).first(), { pause: 2500 });
    },
  },
  {
    // Feature card "Schedule": an automation's trigger becomes a Schedule, every day at 09:00
    // Los Angeles time, and it is switched on. Cleanup puts it back afterwards.
    name: "schedule",
    async prepare(page, { origin }) {
      await unschedule(page, origin);
    },
    async run(page, { origin, ready }) {
      await openAutomation(page, origin, SCHEDULED);
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.locator(".react-flow__node").first(), { pause: 1000 });
      await press(page, page.locator("#trigger-kind"), { pause: 900 });
      await press(page, page.getByRole("option", { name: /^Schedule/ }), { pause: 1200 });
      await press(page, page.getByRole("radio", { name: "Every day" }), { pause: 1800 });
      await press(page, page.getByRole("button", { name: "Save", exact: true }), { pause: 600 });
      await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await press(page, page.locator("main").getByRole("switch").first(), { pause: 2500 });
    },
    async cleanup(page, { origin }) {
      await unschedule(page, origin);
    },
  },
  {
    // Feature card "Templates": New automation, pick Clips For Social, choose TikTok in the clips
    // step and switch it on. Cleanup deletes the copy so uploads are not clipped twice.
    name: "templates",
    async prepare(page, { origin }) {
      await removeTemplateCopies(page, origin);
      await page.goto(`${origin}/automations/new`);
      await settled(page);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1000);
      await press(page, page.getByRole("link", { name: "New automation" }).first(), { pause: 600 });
      await settled(page);
      await page.getByText(TEMPLATE, { exact: true }).first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      await glide(page, 160);
      await page.waitForTimeout(600);
      await press(page, page.getByText(TEMPLATE, { exact: true }).first(), { pause: 600 });
      await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
      madeFromTemplate = new URL(page.url()).pathname;
      const step = page.locator(".react-flow__node", { hasText: "Clips for a platform" });
      await step.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      await press(page, step, { pause: 1000 });
      await press(page, page.getByRole("radio", { name: /^TikTok/ }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: "Save", exact: true }), { pause: 600 });
      await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 20_000 });
      await press(page, page.locator("main").getByRole("switch").first(), { pause: 2500 });
    },
    async cleanup(page, { origin }) {
      await removeTemplateCopies(page, origin);
    },
  },
  ...LATER_SCENES,
];
