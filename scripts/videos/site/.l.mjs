import { chromium } from "@playwright/test";
import { appFrom, LAUNCH, settled, signedInContext } from "./app.mjs";
const app = appFrom();
const b = await chromium.launch(LAUNCH);
const { page } = await signedInContext(b, app, { viewport: { width: 1152, height: 720 } });
await page.goto(app.origin + "/runs"); await settled(page); await page.waitForTimeout(2500);
console.log((await page.locator("main").innerText()).replace(/\s+/g," ").slice(0,900));
console.log("LINKS", (await page.locator('main a[href*="/runs/"], main a[href*="run"]').evaluateAll(es=>es.map(e=>e.getAttribute("href")+" | "+e.innerText.replace(/\s+/g," ").slice(0,80)))).slice(0,6));
await b.close();
