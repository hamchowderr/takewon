import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent } from "@mastra/core/agent";
import { LibSQLStore } from "@mastra/libsql";
import { Memory } from "@mastra/memory";
import { RequestContext } from "@mastra/core/request-context";
import { MockLanguageModelV3 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TURN_USER_KEY } from "../../src/mastra/lib/turn-user";
import {
  chatFileLink,
  uploadIdOf,
  useReadUploadForTests,
  withChatFiles,
  withFileBytes,
} from "../../src/mastra/takewon/chat-files";

/**
 * Chat files live in the team's bucket; a message keeps only `takewon-file:<upload id>`,
 * and the bytes reach the model just for the call (takewon/chat-files.ts).
 */

const UPLOAD = "k57abcdefghij0123";
const PNG = new Uint8Array([137, 80, 78, 71]);

afterEach(() => useReadUploadForTests());

function turnFor(userId: string) {
  const requestContext = new RequestContext();
  requestContext.set(TURN_USER_KEY, userId);
  return requestContext;
}

/** A model that answers "seen" and keeps the prompts it was sent. */
function recordingModel() {
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV3({
    supportedUrls: { "image/*": [/^https:\/\//] },
    doStream: async (options) => {
      prompts.push(options.prompt);
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "text-start", id: "t" });
            controller.enqueue({ type: "text-delta", id: "t", delta: "seen" });
            controller.enqueue({ type: "text-end", id: "t" });
            controller.enqueue({
              type: "finish",
              finishReason: { unified: "stop", raw: "stop" },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
            });
            controller.close();
          },
        }),
      };
    },
  });
  return { model, prompts };
}

type FilePart = { type: string; data?: unknown; text?: string };
const partsOf = (prompt: unknown) =>
  (prompt as { role: string; content: FilePart[] | string }[]).flatMap((m) =>
    Array.isArray(m.content) ? m.content : [],
  );

describe("chat file links", () => {
  it("reads the upload id from a link, and nothing else", () => {
    expect(uploadIdOf(chatFileLink(UPLOAD))).toBe(UPLOAD);
    expect(uploadIdOf(new URL(chatFileLink(UPLOAD)))).toBe(UPLOAD);
    expect(uploadIdOf("takewon-file:../secret")).toBeNull();
    expect(uploadIdOf("https://example.com/a.png")).toBeNull();
    expect(uploadIdOf("data:image/png;base64,AAAA")).toBeNull();
  });

  it("swaps a link for the bytes, read as the person asking", async () => {
    const read = vi.fn(async () => PNG);
    useReadUploadForTests(read);
    const prompt = [
      {
        role: "user",
        content: [
          { type: "text", text: "look" },
          { type: "file", data: new URL(chatFileLink(UPLOAD)), mediaType: "image/png" },
        ],
      },
    ];
    const out = await withFileBytes(prompt, "user_1");
    expect(partsOf(out)[1]?.data).toBe(PNG);
    expect(read).toHaveBeenCalledWith("user_1", UPLOAD);
    // The prompt it was given is not changed.
    expect(partsOf(prompt)[1]?.data).toBeInstanceOf(URL);
    // A second call comes from memory, not the bucket.
    await withFileBytes(prompt, "user_1");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("gives a video, a removed upload or no person as a note naming the upload", async () => {
    useReadUploadForTests(async () => {
      throw new Error("not on this team");
    });
    const file = (mediaType: string) => ({
      type: "file",
      data: chatFileLink(UPLOAD),
      mediaType,
      filename: "ep.mp4",
    });
    const video = partsOf(
      await withFileBytes([{ role: "user", content: [file("video/mp4")] }], "u"),
    );
    expect(video[0]).toEqual({
      type: "text",
      text: `["ep.mp4" (upload ${UPLOAD}) is in the Library. Work on it with the Library tools.]`,
    });
    const gone = partsOf(
      await withFileBytes([{ role: "user", content: [file("image/png")] }], "u"),
    );
    expect(gone[0]?.text).toMatch(/could not be opened/);
    const nobody = partsOf(
      await withFileBytes([{ role: "user", content: [file("image/png")] }], undefined),
    );
    expect(nobody[0]?.text).toMatch(/outside takewon/);
  });

  it("tells Mastra the model takes links, keeping its own URL types", async () => {
    const { model } = recordingModel();
    const wrapped = withChatFiles(model, turnFor("user_1"));
    const urls = await wrapped.supportedUrls;
    expect(urls["image/*"]).toEqual([/^https:\/\//]);
    expect(urls["*/*"]?.some((re) => re.test(chatFileLink(UPLOAD)))).toBe(true);
    expect(wrapped.modelId).toBe(model.modelId);
    expect(wrapped.provider).toBe(model.provider);
  });

  it("runs a whole turn: the model gets the bytes, and nothing is downloaded", async () => {
    useReadUploadForTests(async () => PNG);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { model, prompts } = recordingModel();
    const agent = new Agent({
      id: "files",
      name: "files",
      instructions: "Look.",
      // Mastra's own model type differs from the AI SDK mock's in doGenerate only.
      model: ({ requestContext }) => withChatFiles(model, requestContext) as never,
      memory: new Memory({
        storage: new LibSQLStore({
          id: "chat-files",
          url: `file:${join(mkdtempSync(join(tmpdir(), "chat-files-")), "m.db")}`,
        }),
        options: { lastMessages: 10 },
      }),
    });
    const result = await agent.stream(
      [
        {
          role: "user",
          content: [
            { type: "text", text: "what is this?" },
            { type: "file", data: chatFileLink(UPLOAD), mediaType: "image/png" },
          ],
        },
      ],
      { requestContext: turnFor("user_1"), memory: { thread: "t1", resource: "user_1" } },
    );
    expect(await result.text).toBe("seen");
    const sent = partsOf(prompts[0]).find((p) => p.type === "file");
    expect(sent?.data).toEqual(PNG);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    // What is stored is the link, never the bytes.
    const memory = await agent.getMemory();
    const { messages } = await memory!.recall({ threadId: "t1", resourceId: "user_1" });
    const stored = JSON.stringify(messages);
    expect(stored).toContain(chatFileLink(UPLOAD));
    expect(stored).not.toContain("iVBORw");
    expect(stored).not.toContain("base64");
  });
});
