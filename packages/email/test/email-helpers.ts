import { vi } from "vitest";

export const branding = { appName: "takewon" };

// The official toSend SDK calls the global fetch, so the tests stand in for it there.
export function answer(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  vi.stubGlobal("fetch", fake);
  return { fake, calls };
}
