import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { PRODUCT_NAME } from "@takewon/automation-core";

// The product name is written lowercase, "takewon", in everything people read: pages, emails,
// titles, the agent's words and its guide. Code identifiers (WhyTakewon, X-Takewon-Token) keep
// their casing, and so does the desktop app's Videos/Takewon folder, which is a path on disk.

const ROOT = path.resolve(__dirname, "../..");
const SCANNED = ["src", "convex", "packages"];
const SKIP_DIRS = new Set(["node_modules", "dist", "_generated", ".turbo", "tests", "test"]);
const CODE = /\.(ts|tsx)$/;
// A capitalised name that is not part of an identifier, a path or an address.
const CAPITALISED = /(?<![-\w/.@\\])Takewon(?![-\w])/;
const COMMENT = /^\s*(\/\/|\*|\/\*|\{\/\*)/;

function isScanned(file: string) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  if (/\.(test|spec)\.(ts|tsx)$/.test(rel)) return false;
  if (rel.startsWith("packages/")) {
    if (rel.endsWith(".md")) {
      return /^packages\/agent\/(knowledge|skills)\//.test(rel) && !rel.endsWith("README.md");
    }
    return rel.includes("/src/") && CODE.test(rel);
  }
  return CODE.test(rel);
}

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (isScanned(full)) out.push(full);
  }
  return out;
}

function capitalisedNames(text: string, markdown = false) {
  return text
    .split("\n")
    .map((line, i) => ({ line: i + 1, text: line }))
    .filter(({ text: line }) => (markdown || !COMMENT.test(line)) && CAPITALISED.test(line));
}

describe("the product name", () => {
  test("is lowercase", () => {
    expect(PRODUCT_NAME).toBe("takewon");
  });

  test("the check catches a capitalised name and leaves identifiers, paths and comments alone", () => {
    expect(capitalisedNames('title: "Welcome to Takewon"')).toHaveLength(1);
    expect(capitalisedNames("<p>Takewon saved it.</p>")).toHaveLength(1);
    expect(capitalisedNames("export function WhyTakewon() {}")).toHaveLength(0);
    expect(capitalisedNames('headers: { "X-Takewon-Token": key }')).toHaveLength(0);
    expect(capitalisedNames('const folder = "Videos/Takewon";')).toHaveLength(0);
    expect(capitalisedNames("// Takewon's own setup")).toHaveLength(0);
  });

  test("is never capitalised in text people read", () => {
    const found = SCANNED.flatMap((dir) => walk(path.join(ROOT, dir), [])).flatMap((file) =>
      capitalisedNames(readFileSync(file, "utf8"), file.endsWith(".md")).map(
        ({ line, text }) => `${path.relative(ROOT, file)}:${line}: ${text.trim()}`,
      ),
    );
    expect(found).toEqual([]);
  });
});
