import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// Screens use the components shadcn/ui and AI Elements ship instead of hand-built copies.
// Each check names the component to use. components/ui and components/ai-elements are
// where those components live, so they are not scanned.

const SRC = path.resolve(__dirname, "../..");
const SKIP_DIRS = new Set(["node_modules", "ui", "ai-elements"]);

function files(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.tsx$/.test(name) && !/\.(test|spec)\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

function hits(pattern: RegExp) {
  const found: string[] = [];
  for (const file of files(SRC)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (pattern.test(line)) found.push(`${path.relative(SRC, file)}:${i + 1}`);
      });
  }
  return found;
}

describe("stack components", () => {
  test("loaders use Spinner, not a lucide loader icon", () => {
    expect(hits(/\b(Loader2|Loader2Icon|LoaderCircle)\b/)).toEqual([]);
  });

  test("placeholders use Skeleton, not a pulsing grey block", () => {
    expect(hits(/bg-muted\b[^"'`]*animate-pulse|animate-pulse[^"'`]*bg-muted\b/)).toEqual([]);
  });

  test("choices use RadioGroup and Checkbox, not hand-built radios or checkboxes", () => {
    // The Support page and agent settings are being reworked in their own changes.
    const found = hits(/role="(radio|radiogroup|checkbox)"/).filter(
      (hit) =>
        !hit.startsWith("components/support/categories.tsx") &&
        !hit.startsWith("components/settings/agent-card.tsx"),
    );
    expect(found).toEqual([]);
  });

  test("radios use RadioGroupItem, not a native radio", () => {
    expect(hits(/type="radio"/)).toEqual([]);
  });

  test("list filters use Tabs, not a hand-built tab list", () => {
    // Carousel slide dots follow the shadcn Carousel example; the MCP page is being
    // reworked with the other integration pages.
    const found = hits(/role="(tab|tablist)"/).filter(
      (hit) =>
        !hit.startsWith("components/library/carousel-view.tsx") &&
        !hit.startsWith("components/settings/mcp-settings.tsx"),
    );
    expect(found).toEqual([]);
  });
});
