import { afterEach, describe, expect, test, vi } from "vitest";

import { preferHttps } from "./integrations/toolkitConnections";

/**
 * A toolkit saved as http:// behind a proxy that sends http to https costs an extra round
 * trip on every call (Files waited on it for each folder). The https address is kept when
 * the toolkit answers there.
 */
afterEach(() => vi.unstubAllGlobals());

function toolkitAnswering(on: "https" | "http") {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      asked.push(url.origin);
      if (url.protocol !== `${on}:`) throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ response: "Authorized", build_number: "210" }));
    }),
  );
  return asked;
}

describe("preferHttps", () => {
  test("moves an http address to https when the toolkit answers there", async () => {
    toolkitAnswering("https");
    expect(await preferHttps({ baseUrl: "http://media.example.com", apiKey: "k" })).toBe(
      "https://media.example.com",
    );
  });

  test("keeps an http address that only answers on http", async () => {
    toolkitAnswering("http");
    expect(await preferHttps({ baseUrl: "http://192.168.1.20:8080", apiKey: "k" })).toBe(
      "http://192.168.1.20:8080",
    );
  });

  test("leaves an https address alone without asking anything", async () => {
    const asked = toolkitAnswering("https");
    expect(await preferHttps({ baseUrl: "https://media.example.com", apiKey: "k" })).toBe(
      "https://media.example.com",
    );
    expect(asked).toEqual([]);
  });

  test("keeps the path of a toolkit under a folder", async () => {
    toolkitAnswering("https");
    expect(await preferHttps({ baseUrl: "http://example.com/toolkit", apiKey: "k" })).toBe(
      "https://example.com/toolkit",
    );
  });
});
