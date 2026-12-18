import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import { chatQueue } from "../lib/queues";
import { posted, settled, setUp, openRoom, setPosted } from "./slackReview.testkit";

describe("the chat queue", () => {
  test("a team's posts to Slack go one at a time, and the queue is empty once they are sent", async () => {
    const setup = await setUp();
    const { t, team, jordan } = setup;
    const { clipId } = await openRoom(setup);
    await jordan.as.mutation(api.review.reviews.comment, {
      clipId,
      body: "@Dev Patel is the logo too small?",
      time: 4,
      version: 1,
    });
    const key = `slack:${team}`;
    // The review's news is out with the chat pool; the mention waits its turn.
    expect(await t.run((ctx) => chatQueue.status(ctx, key))).toMatchObject({
      running: 1,
      waiting: 1,
    });
    await settled(t);
    expect(await t.run((ctx) => chatQueue.status(ctx, key))).toMatchObject({
      running: 0,
      waiting: 0,
    });
    expect(posted.filter((one) => one.channel === "C0VIDEO")).toHaveLength(2);
  });

  test("posts that waited before the queue was used go into it when the post ahead is done", async () => {
    const setup = await setUp();
    const { t, team } = setup;
    // Two old rows, shaped like the review's news, waited before the queue was used.
    const { reviewId } = await openRoom(setup);
    const post = await t.run(async (ctx) => {
      const rows = await ctx.db.query("reviewChatPosts").collect();
      return rows.at(-1)!.post;
    });
    await settled(t);
    setPosted([]);
    const [ahead, behind] = await t.run(async (ctx) => [
      await ctx.db.insert("reviewChatPosts", { app: "slack", organizationId: team, post }),
      await ctx.db.insert("reviewChatPosts", { app: "slack", organizationId: team, post }),
    ]);
    // The chat pool finishes the post that was sent before the queue existed.
    await t.mutation(internal.review.reviewChatPosts.sent, {
      workId: "work-from-before" as never,
      context: { postId: ahead },
      result: { kind: "success", returnValue: null },
    });
    expect(await t.run((ctx) => ctx.db.get(behind))).toMatchObject({ queued: true });
    await settled(t);
    expect(posted.map((one) => one.text)).toEqual([
      expect.stringContaining(`/review/${reviewId}|Weekly clips>`),
    ]);
    expect(await t.run((ctx) => ctx.db.query("reviewChatPosts").collect())).toEqual([]);
  });
});
