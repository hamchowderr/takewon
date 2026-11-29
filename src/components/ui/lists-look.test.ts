import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every list of things on a page looks the same: soft rounded rows with 8px between them
 * (ItemList and ItemRow, LIST_ROWS and LIST_ROW, or Table with rows="spaced"). These checks
 * read the screens' source, so a new page can't bring back a list in one grey box or
 * between rules without someone noticing.
 */
const ROOT = path.resolve(__dirname, "..");

function screens(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      // Vendored and base components are not screens.
      if (name === "ui" || name === "ai-elements") return [];
      return screens(full);
    }
    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [full] : [];
  });
}

const files = screens(ROOT).map((file) => ({
  file: path.relative(ROOT, file),
  source: readFileSync(file, "utf8"),
}));

/** Lists that sit inside a panel of their own, not on a page. */
const PANELS = new Set([
  // The comment thread beside a video in review, inside its own surface panel.
  "review/comment-panel.tsx",
]);

describe("lists look the same everywhere", () => {
  it("finds the screens", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("every table has spaced rows", () => {
    const plain = files.flatMap(({ file, source }) =>
      [...source.matchAll(/<Table\b([^>]*)>/g)]
        .filter((match) => !/rows="spaced"/.test(match[1]))
        .map(() => file),
    );
    expect(plain).toEqual([]);
  });

  it("no table sits in a grey box", () => {
    const boxed = files.filter(({ source }) =>
      /className="[^"]*\bbg-surface\b[^"]*"[^>]*>\s*<Table\b/.test(source),
    );
    expect(boxed.map(({ file }) => file)).toEqual([]);
  });

  it("no list of things is split by rules", () => {
    const ruled = files.filter(
      ({ file, source }) =>
        !PANELS.has(file) && /<(ul|ol)\b[^>]*className=[^>]*\bdivide-y\b/.test(source),
    );
    expect(ruled.map(({ file }) => file)).toEqual([]);
  });

  it("the page lists use the shared rows", () => {
    for (const file of [
      "settings/team-card.tsx",
      "settings/mcp-settings.tsx",
      "settings/integrations-list.tsx",
      "support/help-view.tsx",
      "creators/creator-view.tsx",
      "library/file-runs.tsx",
      "automations/automations-view.tsx",
      "storyboard/storyboard-view.tsx",
    ]) {
      const found = files.find((each) => each.file === file);
      expect(found, file).toBeTruthy();
      expect(found!.source, file).toMatch(/\bLIST_ROWS\b/);
    }
  });
});
