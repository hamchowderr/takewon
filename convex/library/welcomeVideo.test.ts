import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * The welcome video at the end of onboarding (welcomeVideo.ts): the operator sets it, every
 * team sees it, and a team can bring it into its library to edit.
 */

const TOOLKIT = "https://toolkit.example";

type Sent = { url: string; body: Record<string, unknown> };

/** The toolkit downloading whatever it is sent, under the name it was asked for. */
function fakeToolkit() {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push({ url, body });
      if (url.endsWith("/v1/BETA/media/download")) {
        const key = String(body.filename);
        return new Response(
          JSON.stringify({
            code: 200,
            response: {
              media: {
                media_url: `https://files.example/media/${encodeURI(key)}`,
                title: "placeholder",
                filesize: 31_000,
              },
            },
          }),
        );
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return sent;
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.OPERATOR_EMAILS;
  delete process.env.SITE_URL;
});

async function settled(t: ReturnType<typeof backend>, seconds = 10) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

async function setUp() {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  process.env.OPERATOR_EMAILS = "olu.bakare@example.test";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  // backend() sets the local address; this copy has its own, with a trailing slash.
  process.env.SITE_URL = "https://app.example/";
  const team = await addTeam(t, "Salt House");
  const operator = await addPerson(t, "Olu Bakare");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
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
    });
  });
  return { t, team, operator, maya };
}

const downloads = (sent: Sent[]) => sent.filter((one) => one.url.endsWith("/media/download"));

describe("the welcome video", () => {
  test("plays the placeholder until the operator sets one, and only they can", async () => {
    fakeToolkit();
    const { t, operator, maya } = await setUp();
    expect(await t.query(api.library.welcomeVideo.get, {})).toBeNull();
    expect(await maya.as.query(api.library.welcomeVideo.get, {})).toEqual({
      url: "/welcome/placeholder.mp4",
      placeholder: true,
    });
    expect(await maya.as.query(api.library.welcomeVideo.forOperator, {})).toBeNull();
    await expect(
      maya.as.mutation(api.library.welcomeVideo.set, { url: "https://files.example/hello.mp4" }),
    ).rejects.toThrow(/Only the operator/);

    await expect(
      operator.as.mutation(api.library.welcomeVideo.set, { url: "not a link" }),
    ).rejects.toThrow(/starting with https/);
    await operator.as.mutation(api.library.welcomeVideo.set, { url: " files.example/hello.mp4 " });
    expect(await maya.as.query(api.library.welcomeVideo.get, {})).toEqual({
      url: "https://files.example/hello.mp4",
      placeholder: false,
    });
    expect(await operator.as.query(api.library.welcomeVideo.forOperator, {})).toMatchObject({
      url: "https://files.example/hello.mp4",
      setAt: expect.any(Number),
    });

    // Cleared, it goes back to the placeholder.
    await operator.as.mutation(api.library.welcomeVideo.set, {});
    expect(await maya.as.query(api.library.welcomeVideo.get, {})).toMatchObject({
      placeholder: true,
    });
  });

  test("comes into the team's library as Welcome to takewon, ready to edit", async () => {
    const sent = fakeToolkit();
    const { t, team, maya } = await setUp();
    const uploadId = await maya.as.mutation(api.library.welcomeVideo.startWith, {
      organizationId: team,
    });
    expect(
      await maya.as.query(api.library.welcomeVideo.progress, { organizationId: team, uploadId }),
    ).toMatchObject({ status: "importing", itemId: null });
    await settled(t);

    // The placeholder is downloaded from this site's own address.
    expect(downloads(sent)[0].body.media_url).toBe("https://app.example/welcome/placeholder.mp4");
    const done = await maya.as.query(api.library.welcomeVideo.progress, {
      organizationId: team,
      uploadId,
    });
    expect(done).toMatchObject({ status: "ready", itemId: expect.any(String) });
    const [upload] = await maya.as.query(api.library.storage.listUploads, { organizationId: team });
    // Named as ours, not by its file's title.
    expect(upload).toMatchObject({ fileName: "Welcome to takewon.mp4", status: "ready" });
  });

  test("brings in the operator's video when one is set", async () => {
    const sent = fakeToolkit();
    const { t, team, operator, maya } = await setUp();
    await operator.as.mutation(api.library.welcomeVideo.set, {
      url: "https://files.example/hello.mp4",
    });
    await maya.as.mutation(api.library.welcomeVideo.startWith, { organizationId: team });
    await settled(t);
    expect(downloads(sent)[0].body.media_url).toBe("https://files.example/hello.mp4");
  });

  test("is for the team's own members", async () => {
    fakeToolkit();
    const { t, team } = await setUp();
    const stranger = await addPerson(t, "Theo Lindqvist");
    await expect(
      stranger.as.mutation(api.library.welcomeVideo.startWith, { organizationId: team }),
    ).rejects.toThrow(/not on this team/);
  });
});
