import { afterEach, describe, expect, test, vi } from "vitest";
import {
  attachable,
  shareInChat,
  shareText,
  type SharedFile,
} from "../../src/mastra/takewon/chat-share";
import {
  TAKEWON_INSTRUCTIONS,
  TAKEWON_READ_TOOLS,
  takewonTools,
} from "../../src/mastra/takewon/tools";

// Files the agent gives back in a chat app go as attachments when they fit what the app
// takes from a bot, always with a week-long link to the file itself.

const MIB = 1024 * 1024;

function file(over: Partial<SharedFile> = {}): SharedFile {
  return {
    shortId: "C99",
    title: "Hook 1",
    kind: "video",
    size: 4 * MIB,
    url: "https://r2.example/team/Clips/Hook%201.mp4?X-Amz-Signature=abc",
    expiresAt: 0,
    ...over,
  };
}

afterEach(() => vi.unstubAllGlobals());

function poster(platform: string, refuseFiles = false) {
  const posts: { markdown: string; files?: { filename: string; data: Buffer }[] }[] = [];
  return {
    posts,
    poster: {
      platform,
      post: async (message: { markdown: string; files?: { filename: string; data: Buffer }[] }) => {
        if (refuseFiles && message.files) throw new Error("missing_scope");
        posts.push(message);
      },
    },
  };
}

describe("sharing Library files in a chat app", () => {
  test("a clip that fits is attached, named as in the Library, with its link", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4 * MIB)));
    const { posts, poster: p } = poster("discord");
    const shared = await shareInChat([file()], "Here it is.", p);
    expect(shared).toEqual({ attached: ["C99"], linked: [] });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.files?.[0]?.filename).toBe("Hook 1.mp4");
    expect(posts[0]!.files?.[0]?.data.byteLength).toBe(4 * MIB);
    expect(posts[0]!.markdown).toContain("Here it is.");
    expect(posts[0]!.markdown).toContain(`**C99** Hook 1 (4 MB): [Download](${file().url})`);
    expect(posts[0]!.markdown).toContain("7 days");
  });

  test("a file over the app's limit goes as a link only, without being fetched", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const { posts, poster: p } = poster("discord");
    const shared = await shareInChat([file({ size: 40 * MIB })], undefined, p);
    expect(shared).toEqual({ attached: [], linked: ["C99"] });
    expect(fetched).not.toHaveBeenCalled();
    expect(posts[0]!.files).toBeUndefined();
    expect(posts[0]!.markdown).toContain("[Open]");
  });

  test("an unknown size is asked of storage first", async () => {
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (new Headers(init?.headers).get("range")) {
        return new Response(new Uint8Array(1), {
          status: 206,
          headers: { "content-range": `bytes 0-0/${200 * MIB}` },
        });
      }
      throw new Error("should not download");
    });
    const { posts, poster: p } = poster("telegram");
    expect(await shareInChat([file({ size: null })], undefined, p)).toEqual({
      attached: [],
      linked: ["C99"],
    });
    expect(posts[0]!.markdown).toContain("(200 MB)");
  });

  test("when the app refuses files, the links are posted anyway", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(MIB)));
    const { posts, poster: p } = poster("slack", true);
    expect(await shareInChat([file({ size: MIB })], undefined, p)).toEqual({
      attached: [],
      linked: ["C99"],
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.markdown).toContain("[Open]");
  });

  test("each app's limit, and Teams always gets the link", () => {
    expect(attachable("slack", { kind: "video", size: 90 * MIB })).toBe(true);
    expect(attachable("telegram", { kind: "video", size: 60 * MIB })).toBe(false);
    expect(attachable("teams", { kind: "image", size: 1000 })).toBe(false);
    expect(attachable("discord", { kind: "other", size: 1000 })).toBe(false);
    expect(shareText([{ ...file(), attached: false }], undefined)).not.toContain("undefined");
  });

  test("the agent has the tool, needs no approval for it, and is told when to use it", () => {
    expect(takewonTools).toHaveProperty("share_in_chat");
    expect(TAKEWON_READ_TOOLS).toContain("share_in_chat");
    expect(TAKEWON_INSTRUCTIONS).toContain("share_in_chat");
  });
});
