import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { slimOutput } from "../../scripts/slim-output.mjs";
// @ts-expect-error plain .mjs script, no types
import { warmEmbedder } from "../../scripts/warm-embedder.mjs";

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

describe("the embedding model in the image", () => {
  const dockerfile = readFileSync(join(__dirname, "../../Dockerfile"), "utf8");
  const runtime = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));

  it("is downloaded while the image is built, not on the first message", () => {
    expect(runtime).toContain("COPY --from=build /app/packages/agent/scripts/warm-embedder.mjs");
    expect(runtime).toMatch(/RUN node warm-embedder\.mjs/);
  });

  it("is tried again when Hugging Face refuses a download, waiting longer each time", async () => {
    const waits: number[] = [];
    let calls = 0;
    await warmEmbedder({
      embed: async () => {
        calls++;
        if (calls < 3) throw new Error("Api error with status 429");
        return { embeddings: [new Array(384).fill(0)] };
      },
      wait: async (ms: number) => {
        waits.push(ms);
      },
      log: () => {},
      pauseMs: 15_000,
    });
    expect(calls).toBe(3);
    expect(waits).toEqual([15_000, 30_000]);
  });

  it("fails the build when every try fails", async () => {
    await expect(
      warmEmbedder({
        embed: async () => {
          throw new Error("Api error with status 429");
        },
        wait: async () => {},
        log: () => {},
        attempts: 2,
      }),
    ).rejects.toThrow("429");
  });

  it("lands where @mastra/fastembed looks for it", async () => {
    const home = mkdtempSync(join(tmpdir(), "agent-home-"));
    execFileSync(process.execPath, [join(__dirname, "../../scripts/warm-embedder.mjs")], {
      env: { ...process.env, HOME: home },
      stdio: "pipe",
    });
    expect(existsSync(join(home, ".cache/mastra/fastembed-models/fast-bge-small-en-v1.5"))).toBe(
      true,
    );
  }, 120_000);
});
