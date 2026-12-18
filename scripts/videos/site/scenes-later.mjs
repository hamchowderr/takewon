import { footageUrl, settled } from "./app.mjs";
import {
  askAgent,
  carousel,
  FAILING,
  FOLLOW,
  footage,
  glide,
  MOMENTS,
  NEWS,
  open,
  openAgent,
  press,
  readAnswer,
  removeAgentMade,
  removeTeamSteps,
  reviewWaiting,
  runFinishes,
  runsOnFile,
  showFrame,
  waitingReview,
} from "./scene-helpers.mjs";

let earlierFollows = [];

let earlierFailing = [];

let earlierMoments = [];

/** The scenes from "follow" on, recorded after the rest of `SCENES`. */
export const LATER_SCENES = [
  {
    // Feature card "Follow the speaker": the news conference is run through Vertical That
    // Follows The Speaker, and the vertical clip it made plays, keeping the speaker in frame.
    name: "follow",
    async prepare(page, { origin }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      earlierFollows = await runsOnFile(page, FOLLOW);
    },
    async run(page, { origin, ready }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: FOLLOW }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, FOLLOW)).find((href) => !earlierFollows.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The follow-the-speaker run never showed on the Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await runFinishes(page, 300_000);
      await page.waitForTimeout(1500);
      await glide(page, 420);
      await page.waitForTimeout(800);
      const made = page.locator("main button", { has: page.locator("video") }).first();
      await press(page, made, { pause: 1500 });
      await page.evaluate(() => {
        const video = [...document.querySelectorAll("video")].pop();
        if (video) {
          // From where Zena Cardman answers, so the frame is seen following her.
          video.muted = true;
          video.currentTime = 12;
          void video.play();
        }
      });
      await page.waitForTimeout(9000);
    },
  },
  {
    // Feature card "Editors": a finished Clips For Social run opens in an editing app: the
    // timeline for Premiere Pro and DaVinci Resolve, one for Final Cut Pro, and the clips.
    name: "editors",
    prepare: open("/runs"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/runs`);
      await settled(page);
      // The newest Clips For Social run, finished by now.
      const done = page.locator('main a[href*="/runs/"]', { hasText: "Clips For Social" });
      await done.first().waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1000);
      await press(page, done.first(), { pause: 600 });
      await page.getByRole("button", { name: "Open in editor" }).waitFor({ timeout: 30_000 });
      await settled(page);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Open in editor" }), { pause: 1500 });
      const dialog = page.getByRole("dialog");
      for (const row of ["Clips For Social.xml", "Clips For Social.fcpxml", "Finished clips"]) {
        const line = dialog.getByText(row).first();
        const box = await line.boundingBox();
        if (box)
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
        await page.waitForTimeout(1400);
      }
      const all = dialog.getByRole("button", { name: "Download everything" });
      const box = await all.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
      await page.waitForTimeout(2200);
    },
  },
  {
    // Feature card "Alerts": a run sends its captioned clip to the team's n8n, which is down.
    // The post is tried again and again (sped up), the run fails, and the Inbox says why.
    name: "alerts",
    async prepare(page, { origin }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      earlierFailing = await runsOnFile(page, FAILING);
      // Earlier takes' failures are marked seen, so this one shows as new.
      await page.goto(`${origin}/inbox`);
      await settled(page);
      const seen = page.getByRole("button", { name: "Mark all as seen" });
      if (await seen.isEnabled().catch(() => false)) await seen.click();
      await page.waitForTimeout(1500);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: FAILING }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, FAILING)).find((href) => !earlierFailing.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The run never showed on the file's Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      // The clip is cut and captioned, then the post to n8n keeps failing for minutes.
      fast(true);
      await page.getByText("Failed").first().waitFor({ timeout: 1_200_000 });
      fast(false);
      await page.waitForTimeout(1500);
      await glide(page, 360);
      await page.waitForTimeout(2500);
      await press(page, page.getByRole("link", { name: /^Inbox/ }).first(), { pause: 600 });
      await settled(page);
      await page.waitForTimeout(3500);
    },
  },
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
  {
    // Hero "Or Build Your Own": a job is described to the agent, it builds the automation from
    // plain steps (each change approved), tries it on an upload and says how it went.
    name: "agent-builds",
    async prepare(page, { origin }) {
      await removeAgentMade(page, origin);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      await askAgent(
        page,
        "When an interview is uploaded, cut clips for TikTok, caption them and put our logo on them. Test it on Meet Zena Cardman.",
        fast,
      );
      await readAnswer(page, 500);
      const open = page.getByRole("link", { name: /^Open the automation/ }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
    async cleanup(page, { origin }) {
      await removeAgentMade(page, origin);
    },
  },
  {
    // Editing With AI use case page: the edit is described once in chat, the agent builds it
    // as plain steps and tests it on the talk to camera. The automation is kept, so it runs on
    // every new upload and its outputs show on the page.
    name: "editing-ai",
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      await askAgent(
        page,
        "Every time I upload a talk to camera, take out the long pauses, make one set of vertical clips that follow me, captioned in our brand, for TikTok, Instagram Reels and YouTube Shorts alike. Test it on Claude Event Interview.",
        fast,
      );
      await readAnswer(page, 500);
      const open = page.getByRole("link", { name: /^Open the automation/ }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
  },
  {
    // Editing With AI use case page: edits asked for in plain words. The agent writes each one
    // as an FFmpeg step, tries it on the talk to camera and saves it for the team, then puts one
    // in an automation that runs on every new upload. The steps and automation are kept.
    name: "ffmpeg-edits",
    async prepare(page, { origin }) {
      await removeTeamSteps(page, origin);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/steps`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      const asks = [
        "Keep only 0:49 to 0:59 of Claude Event Interview, in 1080p. Save it for the team as a step.",
        "Now mirror that 10-second clip left to right and make it black and white. Save that as a step too.",
        "Speed that 10-second clip up to 1.5 times, the sound too. Save it as a step.",
        "Crop that 10-second clip to a square around the middle and put Build in public across the top in green. Save it as a step.",
        "No, I don't want the text green. I want it red. Save that one too.",
        "Make an automation that runs on every new upload: keep the first 30 seconds, then mirror it and make it black and white.",
      ];
      for (const ask of asks) {
        await askAgent(page, ask, fast);
        await readAnswer(page, 300);
      }
      const open = page.getByRole("link", { name: /^Open / }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
  },
  {
    // Feature card "Steps": the agent writes a step the team does not have, tries it on an
    // upload, saves it for the team and puts it in an automation.
    name: "steps",
    async prepare(page, { origin }) {
      await removeAgentMade(page, origin);
      await removeTeamSteps(page, origin);
      await page.goto(`${origin}/steps`);
      await settled(page);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/steps`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await glide(page, 300);
      await page.waitForTimeout(800);
      await openAgent(page);
      // Two requests: a step saved in one turn is only offered to automations from the next.
      await askAgent(
        page,
        "Write a new step for us: a thin frame in our brand colour, #FF6F61, around the whole video. Try it on Crew interview, then save it for the team.",
        fast,
      );
      await readAnswer(page, 400);
      await askAgent(
        page,
        "Now make an automation I run by hand that captions a video, then adds that frame.",
        fast,
      );
      await readAnswer(page, 300);
      const open = page.getByRole("link", { name: /^Open / }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
    async cleanup(page, { origin }) {
      await removeAgentMade(page, origin);
      await removeTeamSteps(page, origin);
    },
  },
  {
    // Feature card "Best moments": Coaching Session Pack runs on the 3-minute interview and
    // comes back with chapters, show notes and captioned clips of the best moments.
    name: "moments",
    async prepare(page, { origin }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await page.locator('a[href^="/automations/"]').first().waitFor({ timeout: 30_000 });
      const has = await page.getByText(MOMENTS, { exact: true }).count();
      if (!has) {
        await page.goto(`${origin}/automations/new`);
        await settled(page);
        await page.getByText(MOMENTS, { exact: true }).first().click();
        await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
      }
      await page.goto(await footage(page, origin));
      await settled(page);
      earlierMoments = await runsOnFile(page, MOMENTS);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(await footage(page, origin));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: MOMENTS }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, MOMENTS)).find((href) => !earlierMoments.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The Coaching Session Pack run never showed on the Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      fast(true);
      await runFinishes(page, 900_000);
      fast(false);
      await page.waitForTimeout(2000);
      for (let i = 0; i < 4; i++) {
        await glide(page, 380, 30);
        await page.waitForTimeout(1800);
      }
    },
  },
  {
    // Hero tab "Review" and feature card "Approve before anything goes out": a review of the
    // clips an automation made, a comment pinned to the paused moment, then Approve.
    name: "review",
    async prepare(page, { origin }) {
      await reviewWaiting(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/review`);
      await settled(page);
      await ready();
      await page.waitForTimeout(2000);
      // The room's three columns need the width: with the sidebar open it scrolls sideways
      // at this size (dash-m18k). It folds on camera, so the video opens on the team logo.
      await press(page, page.getByRole("button", { name: "Toggle Sidebar" }), { pause: 1000 });
      await press(page, waitingReview(page).first(), { pause: 0 });
      await page.getByRole("button", { name: "Approve" }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      // The second clip opens on a captioned frame.
      await press(page, page.getByText(/clip 2 captioned/).first(), { pause: 1500 });
      const play = page.getByRole("button", { name: "Play" });
      await press(page, play, { pause: 0 });
      await page.waitForTimeout(4500);
      await press(page, page.getByRole("button", { name: "Pause" }), { pause: 1200 });
      await press(page, page.getByPlaceholder("Leave a comment…"), { pause: 300 });
      await page.keyboard.type("Move the captions up a little here so they clear the desk.", {
        delay: 35,
      });
      await page.waitForTimeout(800);
      await press(page, page.getByRole("button", { name: "Send comment" }), { pause: 2500 });
      await press(page, page.getByRole("button", { name: "Approve" }), { pause: 1500 });
      const confirm = page.getByRole("alertdialog").getByRole("button", { name: /Approve/ });
      if (await confirm.isVisible().catch(() => false)) await press(page, confirm, { pause: 0 });
      await page.waitForTimeout(3500);
    },
  },
];
