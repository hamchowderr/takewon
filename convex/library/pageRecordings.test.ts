import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { cleanPageUrl, describeStep, profileName, recordingFileName } from "../lib/pageRecording";
import { scriptAround } from "../lib/pageRecordingTakes/record";
import { addPerson, addTeam } from "../test.setup";
import { TOOLKIT, AGENT_URL, STEPS, stubs, setUp } from "./pageRecordings.testkit";

describe("the rules for page recordings", () => {
  test("the script around a take keeps the nearest lines first, in order, within the cap", () => {
    const takes = ["one", "two", "three", "four", "five"].map((line, n) => ({
      _id: `t${n}` as never,
      line,
    }));
    expect(scriptAround(takes, "t2" as never)).toBe("one\ntwo\nfour\nfive");
    expect(scriptAround(takes, "t2" as never, 8)).toBe("two\nfour");
  });

  test("a page address is http or https, and https is added when left out", () => {
    expect(cleanPageUrl("example.com/pricing")).toBe("https://example.com/pricing");
    expect(cleanPageUrl(" http://localhost:3000 ")).toBe("http://localhost:3000/");
    expect(cleanPageUrl("javascript:alert(1)")).toBeNull();
    expect(cleanPageUrl("file:///etc/passwd")).toBeNull();
    expect(cleanPageUrl("not a page")).toBeNull();
  });

  test("a recording is named for its take, and a sign-in's profile is the team's own", () => {
    expect(recordingFileName(4, "Open the pricing page: plans/prices?")).toBe(
      "Take 4 - Open the pricing page plans prices.mp4",
    );
    expect(recordingFileName(2, "Here's Neon's pricing for the free tier.")).toBe(
      "Take 2 - Here's Neon's pricing for the free tier.mp4",
    );
    expect(recordingFileName(3, "...")).toBe("Take 3.mp4");
    expect(profileName("org/1", "abc 2")).toBe("takewon-org1-abc2");
    expect(describeStep({ do: "scroll", direction: "down", amount: 400 })).toBe("Scroll down");
  });
});

describe("recording a take", () => {
  test("waits its turn, is recorded and converted, and goes into the take and the team's files", async () => {
    const { t, maya, shown, rows, run, board } = await setUp();
    const { sent, put } = stubs();
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "example.com",
      notes: "Show the yearly prices",
    });
    expect((await rows())[0]).toMatchObject({
      status: "queued",
      place: 1,
      url: "https://example.com/",
    });
    await run();

    const asked = sent.find((call) => call.url === `${AGENT_URL}/takewon/record`)!;
    expect(asked.body).toMatchObject({
      line: "Here are the plans.",
      url: "https://example.com/",
      notes: "Show the yearly prices",
      aspect: "16:9",
      profile: null,
      steps: null,
    });
    expect(String(asked.body.uploadUrl)).toContain("page-recordings/");
    const convert = sent.find((call) => call.url === `${TOOLKIT}/v1/media/convert`)!;
    expect(convert.body).toMatchObject({ format: "mp4", video_codec: "libx264" });
    expect(put.some((key) => key.endsWith("Page Recordings/Take 2 - Here are the plans.mp4"))).toBe(
      true,
    );

    const [row] = await rows();
    expect(row).toMatchObject({ status: "done", durationMs: 8200, steps: STEPS });
    const upload = await t.run((ctx) => ctx.db.get(row.uploadId as Id<"uploads">));
    expect(upload).toMatchObject({
      purpose: "recording",
      contentType: "video/mp4",
      size: 4321,
      fileName: "Take 2 - Here are the plans.mp4",
    });
    const take = (await board()).chapters[0].takes[1];
    expect(take.files.recording).toBe(`upload:${row.uploadId}`);
  });

  test("records again with the same clicks, and no AI", async () => {
    const { maya, shown, rows, run } = await setUp();
    const { sent } = stubs();
    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "https://example.com",
        again: true,
      }),
    ).rejects.toThrow(/no saved clicks/);
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "https://example.com",
    });
    await run();
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "https://other.example.com",
      again: true,
    });
    await run();
    const calls = sent.filter((call) => call.url === `${AGENT_URL}/takewon/record`);
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toMatchObject({ steps: STEPS, url: "https://example.com/" });
    expect((await rows())[0].status).toBe("done");
  });

  test("keeps the reason a take could not be recorded", async () => {
    const { maya, shown, rows, run } = await setUp();
    stubs(() =>
      Response.json(
        { error: "The page no longer has what this step clicks.", code: "step_missing" },
        { status: 422 },
      ),
    );
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "https://example.com",
    });
    await run();
    expect((await rows())[0]).toMatchObject({
      status: "failed",
      problem: "The page no longer has what this step clicks.",
    });
  });

  test("refuses takes with no page recording, bad addresses, a second at once, and outsiders", async () => {
    const { t, maya, outsider, said, shown } = await setUp();
    stubs();
    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: said._id,
        url: "https://example.com",
      }),
    ).rejects.toThrow(/no page recording/);
    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "ftp://example.com",
      }),
    ).rejects.toThrow(/web address/);
    await expect(
      outsider.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "https://example.com",
      }),
    ).rejects.toThrow();
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "https://example.com",
    });
    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "https://example.com",
      }),
    ).rejects.toThrow(/already being recorded/);
    // A recording the pool lost part-way says so instead of waiting for ever.
    const [row] = await t.run((ctx) => ctx.db.query("takeRecordings").collect());
    await t.mutation(internal.library.pageRecordings.ended, {
      workId: "w1" as never,
      context: { recordingId: row._id },
      result: { kind: "failed", error: "boom" },
    });
    expect((await t.run((ctx) => ctx.db.get(row._id)))?.status).toBe("failed");
  });
});

describe("a take with no page address", () => {
  test("has its page found by the agent and checked before it is recorded", async () => {
    const { maya, shown, rows, run } = await setUp();
    const { sent } = stubs();
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      notes: "The yearly plans",
    });
    await run();
    const asked = sent.filter((call) => call.url === `${AGENT_URL}/takewon/find-page`);
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({
      line: "Here are the plans.",
      notes: "The yearly plans",
      avoid: [],
      // The other lines of the video, for context.
      script: "Hi there.",
    });
    // Found, not recorded: nothing goes to the recorder until the person says so.
    expect(sent.some((call) => call.url === `${AGENT_URL}/takewon/record`)).toBe(false);
    const [found] = await rows();
    expect(found).toMatchObject({
      status: "found",
      url: "https://example.com/pricing-1",
      pageTitle: "Pricing - Example",
    });
    expect(found.previewUrl).toBeTruthy();
    expect(found.steps).toHaveLength(2);

    // "Find another page" searches again, leaving that page out.
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      notes: "The yearly plans",
      findAnother: true,
    });
    await run();
    const again = sent.filter((call) => call.url === `${AGENT_URL}/takewon/find-page`);
    expect(again[1].body.avoid).toEqual(["https://example.com/pricing-1"]);
    const [second] = await rows();
    expect(second.url).toBe("https://example.com/pricing-2");

    // "Record this" plays the clicks found, on the page found.
    await maya.as.mutation(api.library.pageRecordings.record, { takeId: shown._id, again: true });
    await run();
    const recorded = sent.find((call) => call.url === `${AGENT_URL}/takewon/record`)!;
    expect(recorded.body.url).toBe("https://example.com/pricing-2");
    expect(recorded.body.steps).toEqual(second.steps);
    const [done] = await rows();
    expect(done).toMatchObject({ status: "done", previewUrl: null });
  });

  test("says so when the agent finds no page", async () => {
    const { maya, shown, rows, run } = await setUp();
    vi.stubGlobal("fetch", async () =>
      Response.json(
        { error: "The agent could not find a page for this line.", code: "no_path" },
        { status: 422 },
      ),
    );
    await maya.as.mutation(api.library.pageRecordings.record, { takeId: shown._id, url: "" });
    await run();
    const [row] = await rows();
    expect(row).toMatchObject({
      status: "failed",
      problem: "The agent could not find a page for this line.",
    });
  });
});

describe("a take about the person's own site", () => {
  test("asks which site, then finds the page there and keeps the site for the agent", async () => {
    const { maya, shown, rows, run } = await setUp();
    const { sent } = stubs();
    let first = true;
    vi.stubGlobal(
      "fetch",
      ((original) => async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === `${AGENT_URL}/takewon/find-page` && first) {
          first = false;
          return Response.json(
            { error: "Which site is this about? Give its address.", code: "need_site" },
            { status: 422 },
          );
        }
        return original(input, init);
      })(globalThis.fetch),
    );
    await maya.as.mutation(api.library.pageRecordings.record, { takeId: shown._id });
    await run();
    const [asking] = await rows();
    expect(asking).toMatchObject({
      status: "asking",
      problem: "Which site is this about? Give its address.",
    });
    // Nothing is recorded while the take waits for an answer.
    expect(sent.some((call) => call.url === `${AGENT_URL}/takewon/record`)).toBe(false);

    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        site: { url: "not a site" },
      }),
    ).rejects.toThrow(/web address/);

    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      site: { url: "example.com", share: true },
    });
    await run();
    const searches = sent.filter((call) => call.url === `${AGENT_URL}/takewon/find-page`);
    expect(searches.at(-1)!.body.site).toEqual({
      url: "https://example.com/",
      share: true,
      about: "",
    });
    const [found] = await rows();
    expect(found.status).toBe("found");

    // A search after that does not send the site again: the agent already keeps it.
    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      findAnother: true,
    });
    await run();
    expect(
      sent.filter((call) => call.url === `${AGENT_URL}/takewon/find-page`).at(-1)!.body.site,
    ).toBe(null);
  });
});

describe("sites the agent keeps for a person", () => {
  test("go to the agent for the person who gave them, shared only when they say so", async () => {
    const { t, team, maya, outsider } = await setUp();
    const { sent } = stubs();
    await maya.as.mutation(api.agent.agentSites.remember, {
      organizationId: team,
      url: "example.com",
      about: "Our shop",
    });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const kept = sent.find((call) => call.url === `${AGENT_URL}/takewon/knowledge/site`)!;
    expect(kept.body).toEqual({
      organizationId: team,
      url: "https://example.com/",
      about: "Our shop",
      share: false,
    });
    await expect(
      maya.as.mutation(api.agent.agentSites.remember, { organizationId: team, url: "nope" }),
    ).rejects.toThrow(/web address/);
    await expect(
      outsider.as.mutation(api.agent.agentSites.remember, {
        organizationId: team,
        url: "example.com",
      }),
    ).rejects.toThrow();
  });

  test("offer sharing only when there is someone on the team to share with", async () => {
    const { t, team, maya } = await setUp();
    expect(await maya.as.query(api.agent.agentSites.canShare, { organizationId: team })).toBe(true);
    const solo = await addTeam(t, "Solo Studio");
    const sam = await addPerson(t, "Sam Lee", [solo], "owner");
    expect(await sam.as.query(api.agent.agentSites.canShare, { organizationId: solo })).toBe(false);
  });
});

describe("saved sign-ins", () => {
  test("open a browser to sign in, are kept once signed in, and recordings use them", async () => {
    const { maya, team, shown, run } = await setUp();
    const { sent } = stubs();
    const started = await maya.as.action(api.library.pageRecordings.startSignIn, {
      organizationId: team,
      name: "Example Studio admin",
      url: "app.example.com/login",
    });
    expect(started.liveViewUrl).toBe("https://live.example/s1");
    const start = sent.find((call) => call.url === `${AGENT_URL}/takewon/sign-in/start`)!;
    expect(String(start.body.profile)).toMatch(/^takewon-[A-Za-z0-9_-]+$/);
    expect(start.body.url).toBe("https://app.example.com/login");

    // Not usable until the person says they are signed in.
    await expect(
      maya.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "https://app.example.com",
        signInId: started.signInId,
      }),
    ).rejects.toThrow(/Finish signing in/);
    await maya.as.action(api.library.pageRecordings.finishSignIn, { signInId: started.signInId });
    expect(
      await maya.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([expect.objectContaining({ name: "Example Studio admin", status: "saved" })]);

    await maya.as.mutation(api.library.pageRecordings.record, {
      takeId: shown._id,
      url: "https://app.example.com",
      signInId: started.signInId,
    });
    await run();
    const asked = sent.find((call) => call.url === `${AGENT_URL}/takewon/record`)!;
    expect(asked.body.profile).toBe(start.body.profile);

    await maya.as.mutation(api.library.pageRecordings.removeSignIn, { signInId: started.signInId });
    expect(
      await maya.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([]);
  });

  test("one whose browser never opened is not kept, so it can be tried again", async () => {
    const { maya, team } = await setUp();
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "Saved sign-ins need a Firecrawl key." }, { status: 502 }),
    );
    const ask = () =>
      maya.as.action(api.library.pageRecordings.startSignIn, {
        organizationId: team,
        name: "Admin",
        url: "https://app.example.com",
      });
    await expect(ask()).rejects.toThrow(/Firecrawl key/);
    await expect(ask()).rejects.toThrow(/Firecrawl key/);
    expect(
      await maya.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([]);
  });

  test("are the person's own unless they share it with the team", async () => {
    const { maya, dev, team, shown, run, t } = await setUp();
    const { sent } = stubs();
    const started = await maya.as.action(api.library.pageRecordings.startSignIn, {
      organizationId: team,
      name: "Maya's admin",
      url: "https://app.example.com",
    });
    await maya.as.action(api.library.pageRecordings.finishSignIn, { signInId: started.signInId });
    expect(
      await maya.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([expect.objectContaining({ mine: true, shared: false })]);

    // A teammate does not see it, cannot record with it, and cannot remove or share it.
    expect(
      await dev.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([]);
    const devRecords = () =>
      dev.as.mutation(api.library.pageRecordings.record, {
        takeId: shown._id,
        url: "https://app.example.com",
        signInId: started.signInId,
      });
    await expect(devRecords()).rejects.toThrow(/teammate's own sign-in/);
    await expect(
      dev.as.mutation(api.library.pageRecordings.removeSignIn, { signInId: started.signInId }),
    ).rejects.toThrow();
    await expect(
      dev.as.mutation(api.library.pageRecordings.shareSignIn, {
        signInId: started.signInId,
        shared: true,
      }),
    ).rejects.toThrow();
    await expect(
      dev.as.action(api.library.pageRecordings.finishSignIn, { signInId: started.signInId }),
    ).rejects.toThrow();

    // Shared as a team account, the teammate may record with it.
    await maya.as.mutation(api.library.pageRecordings.shareSignIn, {
      signInId: started.signInId,
      shared: true,
    });
    expect(
      await dev.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([expect.objectContaining({ name: "Maya's admin", mine: false, shared: true })]);
    await devRecords();

    // Unshared before its turn comes, the recording does not use it.
    await maya.as.mutation(api.library.pageRecordings.shareSignIn, {
      signInId: started.signInId,
      shared: false,
    });
    await run();
    expect(sent.some((call) => call.url === `${AGENT_URL}/takewon/record`)).toBe(false);
    const [row] = await t.run((ctx) => ctx.db.query("takeRecordings").collect());
    expect(row.status).toBe("failed");
    expect(row.problem).toMatch(/no longer shared with you/);
  });

  test("can be shared with the team from the start", async () => {
    const { maya, dev, team } = await setUp();
    stubs();
    const started = await maya.as.action(api.library.pageRecordings.startSignIn, {
      organizationId: team,
      name: "Team admin",
      url: "https://app.example.com",
      shared: true,
    });
    expect(
      await dev.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).toEqual([expect.objectContaining({ _id: started.signInId, mine: false, shared: true })]);
  });

  test("are the team's own", async () => {
    const { maya, outsider, team } = await setUp();
    stubs();
    const started = await maya.as.action(api.library.pageRecordings.startSignIn, {
      organizationId: team,
      name: "Admin",
      url: "https://app.example.com",
    });
    await expect(
      outsider.as.query(api.library.pageRecordings.signIns, { organizationId: team }),
    ).rejects.toThrow();
    await expect(
      outsider.as.mutation(api.library.pageRecordings.removeSignIn, { signInId: started.signInId }),
    ).rejects.toThrow();
  });
});
