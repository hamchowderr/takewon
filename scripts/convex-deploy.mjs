#!/usr/bin/env node
// Pushes the Convex functions with `convex deploy`, and tries again when the connection to
// the self-hosted Convex drops. The CLI gives up after six quick retries (about two
// minutes) with "Unable to pull deployment config ... fetch failed"; such a drop between a
// GitHub runner and the server left the live backend behind main until the next merge.
// Before each new try it asks the server for /version and prints what happened, so the
// cause shows in the log. Any other failure, such as a schema error, stops at once.
// Run by the Live backend and Preview backend workflows, with CONVEX_SELF_HOSTED_URL and
// CONVEX_SELF_HOSTED_ADMIN_KEY set; the arguments go to `convex deploy`.
//
//   node scripts/convex-deploy.mjs -y --typecheck disable
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** What `convex deploy` prints when it could not reach the server at all. */
export const CONNECTION_LOST =
  /fetch failed|Unable to pull deployment config|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|UND_ERR_/;

/**
 * Runs the deploy up to `attempts` times. Only a lost connection is tried again, after
 * pauseMs, then twice that, and so on. Resolves to the exit code of the last try.
 */
export async function deployWithRetries({ run, probe, wait, log, attempts = 3, pauseMs = 30_000 }) {
  for (let attempt = 1; ; attempt++) {
    const { code, output } = await run();
    if (code === 0) return 0;
    if (attempt >= attempts || !CONNECTION_LOST.test(output)) return code || 1;
    const pause = pauseMs * attempt;
    log(
      `::warning::The deploy lost its connection to the Convex server (try ${attempt} of ${attempts}). ` +
        `${await probe()} Trying again in ${pause / 1000} s.`,
    );
    await wait(pause);
  }
}

/** One line on whether the server answers /version, with the network error if it doesn't. */
export async function probeServer(url, timeoutMs = 15_000) {
  const started = Date.now();
  try {
    const res = await fetch(new URL("/version", url), { signal: AbortSignal.timeout(timeoutMs) });
    return `${url}/version answered ${res.status} in ${Date.now() - started} ms.`;
  } catch (error) {
    const cause = error?.cause?.code ?? error?.cause?.message ?? error?.name ?? "";
    return `${url}/version failed after ${Date.now() - started} ms: ${error?.message}${cause ? ` (${cause})` : ""}.`;
  }
}

function runDeploy(args) {
  return new Promise((resolve) => {
    const child = spawn("pnpm", ["exec", "convex", "deploy", ...args], {
      stdio: ["inherit", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
      process.stderr.write(chunk);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });
}

async function main(args) {
  const url = process.env.CONVEX_SELF_HOSTED_URL;
  if (!url) throw new Error("Set CONVEX_SELF_HOSTED_URL.");
  process.exitCode = await deployWithRetries({
    run: () => runDeploy(args),
    probe: () => probeServer(url),
    wait: (ms) => sleep(ms),
    log: (line) => console.log(line),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
