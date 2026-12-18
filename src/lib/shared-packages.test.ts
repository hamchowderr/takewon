import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

/**
 * The app imports the shared packages through their index files. Without
 * `"sideEffects": false` the bundler keeps every module an index re-exports, so one
 * name (the product name for the sign-in words) brought the whole automation package
 * into every page. With it, the bundler drops what no page uses; that is only safe while
 * no file in the package is imported just for what it does on load.
 */
const shared = nextConfig.transpilePackages!.map((name) => {
  const dir = join("packages", name.replace("@takewon/", ""));
  return { name, dir, manifest: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) };
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("shared packages the web app bundles", () => {
  it.each(shared)("$name lets the bundler drop modules no page uses", ({ manifest }) => {
    expect(manifest.sideEffects).toBe(false);
  });

  it.each(shared)("$name has no file imported only for what it does on load", ({ dir }) => {
    const bare = sourceFiles(join(dir, "src")).filter((file) =>
      /^import\s+["'][^"']+["'];?\s*$/m.test(readFileSync(file, "utf8")),
    );
    expect(bare).toEqual([]);
  });
});
