import { existsSync } from "node:fs";
import path from "node:path";

import { MOTTO, PRODUCT_NAME } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import manifest from "./manifest";

/** What a phone needs to add Takewon to its Home Screen as an app of its own. */
describe("the app manifest", () => {
  const app = manifest();

  test("names the app and opens it full screen at Home", () => {
    expect(app).toMatchObject({
      id: "/",
      name: PRODUCT_NAME,
      short_name: PRODUCT_NAME,
      description: MOTTO,
      start_url: "/",
      scope: "/",
      display: "standalone",
    });
    expect(app.background_color).toBe("#ffffff");
    expect(app.theme_color).toBe("#ffffff");
  });

  test("has the 192 and 512 icons Chrome asks for, a maskable one, and each file exists", () => {
    const sizes = app.icons!.map((icon) => `${icon.sizes} ${icon.purpose ?? "any"}`);
    expect(sizes).toEqual(
      expect.arrayContaining(["192x192 any", "512x512 any", "512x512 maskable"]),
    );
    for (const icon of app.icons!) {
      expect(existsSync(path.join(__dirname, "../../public", icon.src))).toBe(true);
    }
    expect(existsSync(path.join(__dirname, "apple-icon.png"))).toBe(true);
  });
});
