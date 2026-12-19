import { describe, expect, it } from "vitest";
import type { Doc, Id } from "./_generated/dataModel";
import { otherNotesOf, questionOf, threadOf } from "./agent/reviewAgent";

type Comment = Doc<"reviewComments">;
const id = (name: string) => name as Id<"reviewComments">;
const comment = (fields: Partial<Comment>) =>
  ({
    authorName: "Maya",
    body: "note",
    version: 1,
    time: 0,
    resolved: false,
    ...fields,
  }) as Comment;

const root = id("root");
const comments = [
  comment({ _id: root, body: "Why is this cut here?" }),
  comment({ _id: id("r1"), parentId: root, body: "@agent", authorName: "Sam" }),
  comment({
    _id: id("a1"),
    parentId: root,
    body: "",
    agent: { state: "thinking" } as Comment["agent"],
  }),
  comment({
    _id: id("a2"),
    parentId: root,
    body: "Done.",
    agent: { state: "answered" } as Comment["agent"],
  }),
  comment({ _id: id("n1"), body: "Louder here", time: 65, resolved: true }),
  comment({ _id: id("n2"), body: "On version 2", version: 2 }),
  comment({ _id: id("r2"), parentId: id("n1"), body: "A reply elsewhere" }),
];

describe("threadOf", () => {
  it("is the root and its replies, leaving out unfinished answers", () => {
    expect(threadOf(comments, root)).toEqual([
      { author: "Maya", body: "Why is this cut here?", isAgent: false },
      { author: "Sam", body: "@agent", isAgent: false },
      { author: "Maya", body: "Done.", isAgent: true },
    ]);
  });
});

describe("otherNotesOf", () => {
  it("is the other top notes on the same version, with moments on a video", () => {
    expect(otherNotesOf(comments, root, 1, true)).toEqual([
      { at: "1:05", author: "Maya", body: "Louder here", resolved: true },
    ]);
    expect(otherNotesOf(comments, root, 1, false)[0]?.at).toBeNull();
  });

  it("keeps 40 notes of 500 characters at most", () => {
    const many = Array.from({ length: 45 }, (_, n) =>
      comment({ _id: id(`m${n}`), body: "x".repeat(600) }),
    );
    const notes = otherNotesOf(many, root, 1, false);
    expect(notes).toHaveLength(40);
    expect(notes[0]?.body).toHaveLength(500);
  });
});

describe("questionOf", () => {
  const review = { title: "Launch cut", status: "open" } as Doc<"reviews">;
  const clip = {
    title: "Teaser",
    versions: [{ url: "https://cdn/one.mp4" }, { url: "https://cdn/two.mp4" }],
  } as Doc<"reviewClips">;
  const answer = comment({
    _id: id("a1"),
    parentId: root,
    version: 2,
    time: 9,
    agent: { askedBy: "sam", state: "thinking" } as Comment["agent"],
  });
  const asked = [
    comment({ _id: root, version: 1, time: 65, authorName: "Maya" }),
    comment({ _id: id("r1"), parentId: root, authorId: "sam", authorName: "Sam" }),
  ];

  it("uses the thread's version and moment, and names who asked", () => {
    const question = questionOf({ review, clip, answer, comments: asked, rootId: root });
    expect(question.clip).toEqual({
      title: "Teaser",
      version: 1,
      versions: 2,
      url: "https://cdn/one.mp4",
      isVideo: true,
    });
    expect(question.moment).toEqual({ seconds: 65, label: "1:05" });
    expect(question.askedBy).toBe("Sam");
    expect(question.automation).toBeNull();
  });

  it("falls back to the newest version, the answer's moment and a teammate", () => {
    const question = questionOf({ review, clip, answer, comments: [], rootId: root });
    expect(question.clip.url).toBe("https://cdn/two.mp4");
    expect(question.clip.version).toBe(2);
    expect(question.moment).toEqual({ seconds: 9, label: "0:09" });
    expect(question.askedBy).toBe("A teammate");
  });
});
