import { describe, expect, it, vi } from "vitest";
import {
  LOOK_WATCHES,
  lookAgent,
  lookPrompt,
  lookRequest,
  useLookModelForTests,
} from "../../src/mastra/takewon/look";
import { createTakewonRoutes } from "../../src/mastra/takewon/routes";
import { ctx, find } from "../helpers/route-harness";

/**
 * POST /takewon/look: The dashboard sends a sheet of frames from a sample video, once,
 * and gets back what the model saw as text. The model is the stand-in (AIMock); its answer
 * is at the top of fixtures/chat.json.
 */

const route = find(createTakewonRoutes(), "/takewon/look", "POST");

const SHEET = "http://toolkit.internal.test/sheet.png";
const ASKED = {
  sheet: SHEET,
  name: "Cafe sample reel",
  width: 1080,
  height: 1920,
  duration: 31.5,
  shotSeconds: 2.25,
  organizationId: "team_1",
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);

describe("the agent copying a look", () => {
  it("sends the sheet itself to the model and answers with what it saw", async () => {
    const images: unknown[] = [];
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === SHEET) return new Response(PNG, { headers: { "content-type": "image/png" } });
      if (url.includes("/v1/messages") && typeof init?.body === "string") {
        const body = JSON.parse(init.body) as {
          messages: { content: string | { type: string }[] }[];
        };
        for (const message of body.messages) {
          if (Array.isArray(message.content)) {
            images.push(...message.content.filter((part) => part.type === "image"));
          }
        }
      }
      return realFetch(input, init);
    });
    try {
      const { c, captured } = ctx({ resourceId: "u1", body: ASKED });
      await route.handler(c);
      expect(captured.status).toBe(200);
      const answer = JSON.parse((captured.body as { answer: string }).answer) as {
        fill: string;
        captions: { position: string };
      };
      expect(answer.fill).toBe("blur");
      expect(answer.captions.position).toBe("middle");
      expect(images).toEqual([
        {
          type: "image",
          source: {
            type: "base64",
            media_type: "image/png",
            data: Buffer.from(PNG).toString("base64"),
          },
        },
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("says so, without asking, when the sheet cannot be fetched", async () => {
    const { c, captured } = ctx({
      resourceId: "u1",
      body: { ...ASKED, sheet: "http://127.0.0.1:9/gone.png" },
    });
    await route.handler(c);
    expect(captured.status).toBe(502);
    expect(captured.body).toEqual({ error: "The frames could not be fetched." });
  });

  it("refuses an unsigned call and a body it cannot read", async () => {
    const unsigned = ctx({ body: ASKED });
    await route.handler(unsigned.c);
    expect(unsigned.captured.status).toBe(401);
    const bad = ctx({ resourceId: "u1", body: { ...ASKED, width: "wide" } });
    await route.handler(bad.c);
    expect(bad.captured.status).toBe(400);
  });
});

describe("the agent watching the sample, on a model that watches video", () => {
  const VIDEO = "http://toolkit.internal.test/clip.mp4";
  const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 1, 2, 3]);

  async function asked(body: Record<string, unknown>, lookModel: string | undefined) {
    useLookModelForTests({ model: lookModel });
    const fetched: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      fetched.push(url);
      if (url === VIDEO) return new Response(MP4, { headers: { "content-type": "video/mp4" } });
      if (url === SHEET) return new Response(PNG, { headers: { "content-type": "image/png" } });
      return new Response("", { status: 404 });
    });
    const calls: { content: unknown; watches: unknown }[] = [];
    const generate = vi.spyOn(lookAgent, "generate").mockImplementation((async (
      messages: { content: unknown }[],
      options: { requestContext: { get: (key: string) => unknown } },
    ) => {
      calls.push({
        content: messages[0]!.content,
        watches: options.requestContext.get(LOOK_WATCHES),
      });
      return { text: '{"fill":"crop"}' };
    }) as never);
    try {
      const { c, captured } = ctx({ resourceId: "u1", body });
      await route.handler(c);
      return { captured, calls, fetched };
    } finally {
      generate.mockRestore();
      fetchSpy.mockRestore();
      useLookModelForTests();
    }
  }

  it("sends the small copy of the video itself, and not the sheet", async () => {
    const { captured, calls, fetched } = await asked(
      { ...ASKED, video: VIDEO },
      "vercel/google/gemini-3.8-flash",
    );
    expect(captured.status).toBe(200);
    expect(fetched).toEqual([VIDEO]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.watches).toBe(true);
    const parts = calls[0]!.content as { type: string; mediaType?: string; text?: string }[];
    expect(parts[1]).toMatchObject({ type: "file", mediaType: "video/mp4" });
    expect(parts[0]!.text).toContain(
      "The video is the sample, made small: its first 31.5 seconds.",
    );
  });

  it("reads the sheet when this server has no model that watches video", async () => {
    const { calls, fetched } = await asked({ ...ASKED, video: VIDEO }, undefined);
    expect(fetched).toEqual([SHEET]);
    expect(calls[0]!.watches).toBeUndefined();
    const parts = calls[0]!.content as { type: string }[];
    expect(parts[1]!.type).toBe("image");
  });

  it("falls back to the sheet when the copy cannot be fetched", async () => {
    const { calls, fetched } = await asked(
      { ...ASKED, video: "http://toolkit.internal.test/gone.mp4" },
      "vercel/google/gemini-3.8-flash",
    );
    expect(fetched).toEqual(["http://toolkit.internal.test/gone.mp4", SHEET]);
    expect((calls[0]!.content as { type: string }[])[1]!.type).toBe("image");
    expect(calls[0]!.watches).toBeUndefined();
  });
});

describe("the look prompt", () => {
  it("passes on the sample's size, length and pace", () => {
    const prompt = lookPrompt(lookRequest.parse(ASKED));
    expect(prompt).toContain("Sample: Cafe sample reel");
    expect(prompt).toContain("1080 by 1920 pixels, 31.5 seconds long.");
    expect(prompt).toContain("A new shot starts about every 2.3 seconds.");
    expect(lookPrompt(lookRequest.parse({ ...ASKED, shotSeconds: null }))).toContain(
      "How long its shots last is not known.",
    );
  });

  it("lists the motion styles to name the closest of, when it is given them", () => {
    const prompt = lookPrompt(
      lookRequest.parse({
        ...ASKED,
        styles: [
          { id: "bold-hook", name: "Bold Hook", bestFor: "Coaching, business and sales clips" },
        ],
      }),
    );
    expect(prompt).toContain("Motion styles to pick graphics_style from:");
    expect(prompt).toContain("- bold-hook: Bold Hook, for Coaching, business and sales clips");
    expect(lookPrompt(lookRequest.parse(ASKED))).not.toContain("graphics_style");
  });

  it("asks how the edit plays, to copy it as an edit style", async () => {
    const { LOOK_INSTRUCTIONS } = await import("../../src/mastra/takewon/look");
    for (const field of [
      '"plays"',
      '"graphics"',
      '"graphics_style"',
      '"behind"',
      '"punch_ins"',
      '"broll"',
      '"music"',
      '"sounds"',
    ]) {
      expect(LOOK_INSTRUCTIONS).toContain(field);
    }
  });

  it("asks where a caption sits, so its colours can be measured there", async () => {
    const { LOOK_INSTRUCTIONS } = await import("../../src/mastra/takewon/look");
    for (const field of ['"box_2d"', '"at"', '"frame"', '"box"', '"pop"', '"dimmed"', '"font"']) {
      expect(LOOK_INSTRUCTIONS).toContain(field);
    }
  });
});
