import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { type ReviewPost, reviewPath } from "./reviewPost";

// Where a chat app's post about a review points: the review, opened on its clip and
// comment when the post is about one.

const reviewId = "r1" as Id<"reviews">;
const commentId = "c1" as Id<"reviewComments">;

describe("a review post's link", () => {
  test("opens the review alone for a new review", () => {
    const post: ReviewPost = { kind: "review_opened", reviewId };
    expect(reviewPath(post, null)).toBe("/review/r1");
  });

  test("opens the clip and the comment a reply is about", () => {
    const post: ReviewPost = {
      kind: "team_reply",
      reviewId,
      commentId,
      from: "Jordan",
      body: "ok",
    };
    expect(reviewPath(post, "k1")).toBe("/review/r1?clip=k1&comment=c1");
  });

  test("opens the clip alone when the feedback has no comment", () => {
    const post: ReviewPost = { kind: "client_feedback", reviewId, from: "Maya", body: "Nice" };
    expect(reviewPath(post, "k1")).toBe("/review/r1?clip=k1");
  });
});
