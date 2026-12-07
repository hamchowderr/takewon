import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";

import { FILE, fetchList, looksLikeList, stamp } from "./stamp-refund-list.mjs";

const LIST = "TKWR1.eyJ2IjoxfQ.c2lnbmF0dXJl";

test("writes the list into the checked-in file, and again over an earlier one", () => {
  const source = readFileSync(FILE, "utf8");
  assert.match(source, /RELEASE_REFUND_LIST: string \| null = null;/);
  const once = stamp(source, LIST);
  assert.match(once, /RELEASE_REFUND_LIST: string \| null = "TKWR1\.eyJ2IjoxfQ\.c2lnbmF0dXJl";/);
  assert.match(stamp(once, "TKWR1.b3RoZXI.c2ln"), /= "TKWR1\.b3RoZXI\.c2ln";/);
});

test("refuses anything that isn't a refund list, and a file without the line", () => {
  assert.equal(looksLikeList("TKW1.a.b"), false);
  assert.equal(looksLikeList('TKWR1.a.b";process.exit()//'), false);
  assert.throws(() => stamp(readFileSync(FILE, "utf8"), "<html>"), /Not a refund list/);
  assert.throws(() => stamp("export const X = 1;", LIST), /line not found/);
});

async function serve(status, body) {
  const server = createServer((_req, res) => res.writeHead(status).end(body));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

test("reads the list from the service, and gives none when it can't", async () => {
  const good = await serve(200, `${LIST}\n`);
  assert.equal(await fetchList(good.url), LIST);
  good.server.close();

  const down = await serve(503, "Down");
  assert.equal(await fetchList(down.url), null);
  down.server.close();

  const odd = await serve(200, "<html>Not here</html>");
  assert.equal(await fetchList(odd.url), null);
  odd.server.close();

  assert.equal(await fetchList("http://127.0.0.1:1/"), null);
});
