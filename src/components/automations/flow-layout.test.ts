import { describe, expect, test } from "vitest";

import { canvasFit, PHONE_ZOOM } from "./flow-layout";

const FIT = { maxZoom: 1, duration: 200 };
const nodes = [
  { id: "caption", position: { x: 600 } },
  { id: "trigger", position: { x: -300 } },
  { id: "note", position: { x: -900 }, hidden: true },
  { id: "cut", position: { x: 300 } },
];

describe("where the canvas looks", () => {
  test("a wide screen fits the whole automation", () => {
    expect(canvasFit(FIT, false, nodes)).toBe(FIT);
  });

  test("a phone shows the first step near full size, with room for the next", () => {
    const fit = canvasFit(FIT, true, nodes);
    expect(fit).toMatchObject({
      duration: 200,
      nodes: [{ id: "trigger" }],
      minZoom: PHONE_ZOOM,
      maxZoom: PHONE_ZOOM,
    });
    expect(PHONE_ZOOM).toBeGreaterThanOrEqual(0.8);
  });

  test("an empty canvas on a phone fits as usual", () => {
    expect(canvasFit(FIT, true, [])).toBe(FIT);
  });
});
