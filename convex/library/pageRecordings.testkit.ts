// Shared setup for the pageRecordings tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { afterEach, vi } from "vitest";
import { api } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * Page recordings: a take marked "Page recording" is recorded by the agent from a web page.
 * It waits its turn in one line, the agent server records it and sends the raw video into
 * the bucket, the toolkit turns it into MP4, and the MP4 is kept in the team's "Page
 * Recordings" folder and put into the take. The clicks are kept for recording again.
 */

export const TOOLKIT = "https://toolkit.example";
export const AGENT_URL = "https://agent.example";
const CONVERTED = "https://files.example/out/take.mp4";
export const STEPS = [
  { do: "goto", url: "https://example.com/" },
  { do: "click", target: { role: "link", name: "Pricing", nth: 0 } },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

export type Sent = { url: string; body: Record<string, unknown>; method: string };

/** A stand-in toolkit, bucket, agent server and Firecrawl sign-in. */
export function stubs(agent?: (body: Record<string, unknown>) => Response) {
  const sent: Sent[] = [];
  const put: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(String(init?.body ?? "")) as Record<string, unknown>;
    } catch {
      body = {};
    }
    sent.push({ url, body, method });
    if (url === `${TOOLKIT}/v1/storage/sign`) {
      return Response.json({
        response: {
          url: `https://bucket.example/${String(body.key)}?method=${String(body.method)}`,
        },
      });
    }
    if (url === `${TOOLKIT}/v1/storage/list`) {
      return Response.json({ response: { files: [], folders: [], next_token: null } });
    }
    if (url === `${TOOLKIT}/v1/storage/delete`) return Response.json({ response: { failed: [] } });
    if (url === `${TOOLKIT}/v1/media/convert`)
      return Response.json({ code: 200, response: CONVERTED });
    if (url === CONVERTED) return new Response(new Uint8Array(4321));
    if (url.startsWith("https://bucket.example/") && method === "PUT") {
      put.push(decodeURIComponent(new URL(url).pathname.slice(1)));
      return new Response(null, { status: 200 });
    }
    if (url === `${AGENT_URL}/takewon/record`) {
      return agent
        ? agent(body)
        : Response.json({ steps: STEPS, rehearsed: true, durationMs: 8200, frames: 120 });
    }
    if (url === `${AGENT_URL}/takewon/find-page`) {
      const seen = sent.filter((call) => call.url === url).length;
      return Response.json({
        steps: [
          { do: "goto", url: `https://example.com/pricing-${seen}` },
          { do: "scroll", direction: "down", amount: 500 },
        ],
        url: `https://example.com/pricing-${seen}`,
        title: "Pricing - Example",
        preview: btoa("a picture of the page"),
      });
    }
    if (url === `${AGENT_URL}/takewon/sign-in/start`) {
      return Response.json({ sessionId: "session_1", liveViewUrl: "https://live.example/s1" });
    }
    if (url === `${AGENT_URL}/takewon/sign-in/finish`) return Response.json({ ok: true });
    return new Response(JSON.stringify({ code: 202, job_id: "tk-1" }), { status: 202 });
  });
  return { sent, put };
}

export async function setUp() {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.AGENT_URL = AGENT_URL;
  process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Example Studio");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const outsider = await addPerson(t, "Someone Else", [await addTeam(t, "Other Team")]);
  const dev = await addPerson(t, "Dev Patel", [team]);
  await t.run((ctx) =>
    ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: TOOLKIT,
      apiKeyCipher,
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: maya.id,
      storage: { bucket: "media", endpoint: null, publicUrl: null },
    }),
  );
  const projectId = await maya.as.mutation(api.storyboards.projects.create, {
    organizationId: team,
    name: "Pricing walkthrough",
    package: "blank",
  });
  const storyboardId = await maya.as.mutation(api.storyboards.storyboards.create, {
    projectId,
    script:
      "## Plans\n[Full Screen · You] Hi there.\n[Full Screen · Page recording] Here are the plans.",
  });
  const board = async () => (await maya.as.query(api.storyboards.storyboards.get, { projectId }))!;
  const [said, shown] = (await board()).chapters[0].takes;
  const rows = () => maya.as.query(api.library.pageRecordings.forStoryboard, { storyboardId });
  // The pool runs on its own timers; give it time and let what it started finish.
  const run = async (seconds = 20) => {
    for (let second = 0; second < seconds; second++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  return { t, team, maya, dev, outsider, storyboardId, board, said, shown, rows, run };
}
