import { expect, test } from "./test";

// In the desktop app, the Library's From this computer lists the folders other apps save
// to. Ticking Zoom brings its new recordings into Uploads/Zoom. The app itself is stood in
// for by a small bridge in the page, answering as the real one does (sources.rs,
// watches.rs); the upload goes to the stand-in bucket and lands in the Library for real.

const stamp = Date.now().toString(36);
const TOOLKIT = "http://127.0.0.1:8767";
const SHOTS = process.env.FROM_THIS_COMPUTER_SHOTS;

const BRIDGE = `(() => {
  const ZOOM = { id: "zoom", name: "Zoom", kind: "folder", path: "C:\\\\Users\\\\Lena\\\\Documents\\\\Zoom", media: 2, onlineOnly: false };
  const OBS = { id: "obs", name: "OBS", kind: "folder", path: "C:\\\\Users\\\\Lena\\\\Videos", media: 14, onlineOnly: false };
  const DRIVE = { id: "google-drive", name: "Google Drive", kind: "drive", path: "G:\\\\My Drive", media: null, onlineOnly: true };
  const DROPBOX = { id: "dropbox", name: "Dropbox", kind: "drive", path: "C:\\\\Users\\\\Lena\\\\Dropbox", media: null, onlineOnly: false };
  const CAPCUT = { id: "capcut", name: "CapCut", kind: "folder", path: "C:\\\\Users\\\\Lena\\\\Videos\\\\CapCut", media: 5, onlineOnly: false };
  const DOWNLOADS = { id: "downloads", name: "Downloads", kind: "folder", path: "C:\\\\Users\\\\Lena\\\\Downloads", media: 31, onlineOnly: false };
  const ONEDRIVE = { id: "onedrive", name: "OneDrive", kind: "drive", path: "C:\\\\Users\\\\Lena\\\\OneDrive", media: null, onlineOnly: true };
  const RECORDING = {
    path: ZOOM.path + "\\\\2026-11-28 10.00.00 Weekly call\\\\video1.mp4",
    folder: "2026-11-28 10.00.00 Weekly call",
    name: "2026-11-28 10.00.00 Weekly call.mp4",
    size: 48213,
    contentType: "video/mp4",
  };
  const state = () => JSON.parse(sessionStorage.getItem("bridge") || '{"watches":[],"sent":false}');
  const save = (value) => sessionStorage.setItem("bridge", JSON.stringify(value));
  window.__TAURI_INTERNALS__ = {
    invoke: async (command, args = {}) => {
      const now = state();
      if (command === "found_sources") return [ZOOM, OBS, CAPCUT, DOWNLOADS, DRIVE, ONEDRIVE, DROPBOX];
      if (command === "watched_folders") return now.watches;
      if (command === "watch_source") {
        const source = [ZOOM, OBS, CAPCUT, DOWNLOADS, DRIVE, ONEDRIVE, DROPBOX].find((one) => one.id === args.sourceId);
        const folder = args.folder || source.path;
        const watch = {
          automationId: source.kind === "folder" ? "source:" + source.id : "source:" + source.id + ":" + folder,
          automationName: source.name, organizationId: args.organizationId, prefix: "", folder,
          sourceId: source.id, source: source.name, downloadOnline: args.downloadOnline,
        };
        now.watches = now.watches.filter((one) => one.automationId !== watch.automationId).concat(watch);
        save(now);
        return watch;
      }
      if (command === "choose_source_folder") return args.sourceId === "google-drive" ? "G:\\\\My Drive\\\\Shoots" : null;
      if (command === "unwatch_folder") {
        now.watches = now.watches.filter((one) => one.automationId !== args.automationId);
        save(now);
        return null;
      }
      if (command === "landed_files") {
        return args.automationId === "source:zoom" && !now.sent ? [RECORDING] : [];
      }
      if (command === "send_file") {
        const clip = await (await fetch("http://127.0.0.1:8766/clip.mp4")).blob();
        await fetch(args.url, { method: "PUT", body: clip, headers: { "Content-Type": args.contentType } });
        return null;
      }
      if (command === "landed_sent") {
        now.sent = true;
        save(now);
        return null;
      }
      if (command === "stopped_uploads") return [];
      return null;
    },
  };
})();`;

test("ticking Zoom brings its new recording into Uploads/Zoom", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(BRIDGE);
  await page.setViewportSize({ width: 1280, height: 820 });

  await page.goto("/sign-up");
  await page.locator("#name").fill("Lena Park");
  await page.locator("#email").fill(`lena.local.${stamp}@example.test`);
  await page.locator("#password").fill("from-this-computer-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Park Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your own toolkit", { exact: true })).toBeVisible();

  await page.goto("/library");
  await page.getByRole("button", { name: "From this computer" }).click();
  const window = page.getByRole("dialog", { name: "Bring in from this computer" });
  await expect(window.getByText("2 videos, sounds and pictures there now")).toBeVisible();
  await expect(window.getByText("G:\\My Drive")).toBeVisible();
  await expect(window.getByText("C:\\Users\\Lena\\OneDrive")).toBeVisible();
  await expect(
    window.getByRole("switch", { name: "Bring in new files from CapCut" }),
  ).toBeVisible();
  await expect(
    window.getByRole("switch", { name: "Bring in new files from Downloads" }),
  ).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1 What It Found.png` });

  // A folder inside Google Drive.
  await window
    .locator("[data-source='google-drive']")
    .getByRole("button", { name: "Choose a folder" })
    .click();
  await expect(window.getByText("Shoots", { exact: true })).toBeVisible();
  await expect(window.getByText("Also download files kept online only")).toBeVisible();

  const zoom = window.getByRole("switch", { name: "Bring in new files from Zoom" });
  await zoom.click();
  await expect(zoom).toHaveAttribute("aria-checked", "true");
  // Every row, switch and button stays inside the window, however long a path is.
  const edge = await window.boundingBox();
  // And the window itself fits on the screen, however many places were found.
  expect(edge && edge.y >= 0 && edge.y + edge.height <= 820).toBe(true);
  for (const part of await window.locator("li, [role='switch'], button").all()) {
    const box = await part.boundingBox();
    if (!edge || !box) continue;
    expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width + 0.5);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2 Zoom And A Drive Folder Ticked.png` });
  await page.keyboard.press("Escape");

  // The recording comes in by itself, named after its meeting, from Zoom.
  const item = page.getByLabel(/^Open V\d+ 2026-11-28 10\.00\.00 Weekly call$/);
  await expect(item).toBeVisible({ timeout: 60_000 });
  await item.click();
  await expect(page.getByText("From Zoom").first()).toBeVisible({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3 Recording In The Library.png` });
});
