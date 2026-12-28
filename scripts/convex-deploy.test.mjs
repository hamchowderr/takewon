// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { deployWithRetries, probeServer } from "./convex-deploy.mjs";

const LOST =
  "✖ Error: Unable to pull deployment config from https://api.example\n✖ TypeError: fetch failed\n";

function deploys(...results) {
  const calls = { runs: 0, waits: [], lines: [] };
  const options = {
    run: async () => results[calls.runs++],
    probe: async () => "The server answered.",
    wait: async (ms) => calls.waits.push(ms),
    log: (line) => calls.lines.push(line),
    pauseMs: 30_000,
  };
  return { calls, options };
}

test("a deploy that works runs once", async () => {
  const { calls, options } = deploys({ code: 0, output: "Deployed" });
  assert.equal(await deployWithRetries(options), 0);
  assert.equal(calls.runs, 1);
  assert.deepEqual(calls.waits, []);
});

test("a lost connection is tried again, waiting longer each time", async () => {
  const { calls, options } = deploys(
    { code: 1, output: LOST },
    { code: 1, output: LOST },
    { code: 0, output: "Deployed" },
  );
  assert.equal(await deployWithRetries(options), 0);
  assert.equal(calls.runs, 3);
  assert.deepEqual(calls.waits, [30_000, 60_000]);
  assert.match(calls.lines[0], /^::warning::.*try 1 of 3.*The server answered\..*30 s/);
});

test("gives up after the last try and keeps its exit code", async () => {
  const { calls, options } = deploys(
    { code: 1, output: LOST },
    { code: 1, output: LOST },
    { code: 2, output: LOST },
  );
  assert.equal(await deployWithRetries(options), 2);
  assert.equal(calls.runs, 3);
});

test("any other failure stops at once", async () => {
  const { calls, options } = deploys({ code: 1, output: "✖ Schema validation failed." });
  assert.equal(await deployWithRetries(options), 1);
  assert.equal(calls.runs, 1);
  assert.deepEqual(calls.waits, []);
});

test("the probe says what the server answered", async () => {
  const server = createServer((_req, res) => res.end("1.0")).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.match(await probeServer(url), /\/version answered 200 in \d+ ms\./);
  } finally {
    server.close();
  }
});

test("the probe names the network error when nothing answers", async () => {
  const server = createServer().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  server.close();
  await new Promise((resolve) => server.once("close", resolve));
  assert.match(await probeServer(url), /failed after \d+ ms: fetch failed \(ECONNREFUSED\)\./);
});
