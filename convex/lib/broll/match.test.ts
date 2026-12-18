import { expect, test } from "vitest";
import { momentsAfter, siteKeys } from "./match";
import { MAX_MOMENTS_PER_VIDEO } from "./work";

test("only stock sites with a key are searched, in order", () => {
  expect(siteKeys({ pixabay: "k1", pexels: "" })).toEqual([{ site: "pixabay", key: "k1" }]);
  expect(siteKeys({ pexels: "k2", pixabay: "k1" })).toEqual([
    { site: "pexels", key: "k2" },
    { site: "pixabay", key: "k1" },
  ]);
  expect(siteKeys({})).toEqual([]);
});

test("moments in the skipped opening are left out, and the rest spread over the video", () => {
  const moment = (start: number, end: number) => ({ start, end, show: "sea", said: "" });
  expect(momentsAfter([moment(0, 2), moment(4.6, 6), moment(3, 5.5)], 5)).toEqual([
    moment(4.6, 6),
    moment(3, 5.5),
  ]);
  const many = Array.from({ length: MAX_MOMENTS_PER_VIDEO * 2 }, (_, n) => moment(n, n + 1));
  expect(momentsAfter(many, 0)).toHaveLength(MAX_MOMENTS_PER_VIDEO);
});
