import { COMMENT_LIMIT } from "@takewon/review-core";
import { describe, expect, test } from "vitest";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { checkNewComment, COMMENTS_SHOWN, deleteComment } from "./reviews";

// The checks every new review comment passes, from a teammate or a client, and deleting
// one with its replies.

type Row = { _id: string; clipId: string; parentId?: string };

function fakeCtx(rows: Row[]) {
  const deleted: string[] = [];
  const ctx = {
    db: {
      query: () => ({
        withIndex: () => ({ take: async (limit: number) => rows.slice(0, limit) }),
      }),
      delete: async (id: string) => void deleted.push(id),
    },
  } as unknown as MutationCtx;
  return { ctx, deleted };
}

const clip = { reviewId: "r1", versions: [{}, {}] } as unknown as Doc<"reviewClips">;

describe("a new review comment", () => {
  test("is trimmed, and its moment kept inside the clip and its versions", async () => {
    const { ctx } = fakeCtx([]);
    const checked = await checkNewComment(ctx, clip, {
      body: "  Tighter cut  ",
      time: -3,
      version: 9,
    });
    expect(checked).toMatchObject({ body: "Tighter cut", time: 0, version: 2, existing: [] });
    expect((await checkNewComment(ctx, clip, { body: "x", time: NaN, version: 0 })).version).toBe(
      1,
    );
  });

  test("is refused when empty, too long, or the review is full", async () => {
    const { ctx } = fakeCtx([]);
    await expect(checkNewComment(ctx, clip, { body: "   ", time: 0, version: 1 })).rejects.toThrow(
      "Write something first.",
    );
    await expect(
      checkNewComment(ctx, clip, { body: "a".repeat(COMMENT_LIMIT + 1), time: 0, version: 1 }),
    ).rejects.toThrow("That comment is too long.");
    const full = fakeCtx(
      Array.from({ length: COMMENTS_SHOWN }, (_, i) => ({ _id: `c${i}`, clipId: "k" })),
    );
    await expect(
      checkNewComment(full.ctx, clip, { body: "one more", time: 0, version: 1 }),
    ).rejects.toThrow("This review has too many comments.");
  });
});

test("deleting the first comment of a thread deletes its replies; a reply goes alone", async () => {
  const rows = [
    { _id: "root", clipId: "k" },
    { _id: "reply", clipId: "k", parentId: "root" },
    { _id: "other", clipId: "k" },
  ];
  const first = fakeCtx(rows);
  await deleteComment(first.ctx, rows[0] as unknown as Doc<"reviewComments">);
  expect(first.deleted).toEqual(["reply", "root"]);
  const second = fakeCtx(rows);
  await deleteComment(second.ctx, rows[1] as unknown as Doc<"reviewComments">);
  expect(second.deleted).toEqual(["reply"]);
});
