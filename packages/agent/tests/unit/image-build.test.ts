import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { slimOutput } from "../../scripts/slim-output.mjs";


function fakeOutput() {
  const out = mkdtempSync(join(tmpdir(), "mastra-output-"));
  const bin = join(
    out,
    "node_modules/.pnpm/onnxruntime-node@1.30.0/node_modules/onnxruntime-node/bin/napi-v6",
  );
  for (const dir of ["linux/x64", "linux/arm64", "darwin/arm64", "win32/x64"]) {
    mkdirSync(join(bin, dir), { recursive: true });
    writeFileSync(join(bin, dir, "libonnxruntime.so"), "native");
  }
  return { out, bin };
}

describe("slimming the mastra build output for the image", () => {
  it("keeps only the onnxruntime binaries for the image platform", () => {
    const { out, bin } = fakeOutput();
    const removed = slimOutput(out, { platform: "linux", arch: "x64" });
    expect(existsSync(join(bin, "linux/x64/libonnxruntime.so"))).toBe(true);
    expect(existsSync(join(bin, "linux/arm64"))).toBe(false);
    expect(existsSync(join(bin, "darwin"))).toBe(false);
    expect(existsSync(join(bin, "win32"))).toBe(false);
    expect(removed).toHaveLength(3);
  });

  it("keeps the arm64 copy on an arm64 server", () => {
    const { out, bin } = fakeOutput();
    slimOutput(out, { platform: "linux", arch: "arm64" });
    expect(existsSync(join(bin, "linux/arm64/libonnxruntime.so"))).toBe(true);
    expect(existsSync(join(bin, "linux/x64"))).toBe(false);
  });

  it("does nothing when there is no onnxruntime", () => {
    const out = mkdtempSync(join(tmpdir(), "mastra-output-"));
    expect(slimOutput(out)).toEqual([]);
  });
});
