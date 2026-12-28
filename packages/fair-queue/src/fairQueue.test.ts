/// <reference types="vite/client" />
import { anyApi } from "convex/server";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import schema from "./test-app/schema.js";
import { register } from "./test.js";

const modules = import.meta.glob(["./test-app/**/*.ts"]);
const work = anyApi.work!;

function backend() {
  const t = convexTest(schema, modules);
  register(t);
  return t;
}

describe("fair queue", () => {
  test("a key at its limit never delays another key", async () => {
    const t = backend();
    for (const label of ["big-1", "big-2", "big-3"]) {
      await t.mutation(work.add, { key: "big", label, limit: 1 });
    }
    await t.mutation(work.add, { key: "small", label: "small-1", limit: 1 });
    expect(await t.query(work.started, {})).toEqual(["big-1", "small-1"]);
    expect(await t.query(work.status, { key: "big" })).toMatchObject({ running: 1, waiting: 2 });
  });

  test("a key with limit 1 runs strictly in order", async () => {
    const t = backend();
    for (const label of ["a", "b", "c"]) await t.mutation(work.add, { key: "chat", label });
    expect(await t.query(work.started, {})).toEqual(["a"]);
    await t.mutation(work.done, { label: "a" });
    expect(await t.query(work.started, {})).toEqual(["a", "b"]);
    await t.mutation(work.done, { label: "b" });
    expect(await t.query(work.started, {})).toEqual(["a", "b", "c"]);
    await t.mutation(work.done, { label: "c" });
    expect(await t.query(work.status, { key: "chat" })).toMatchObject({ running: 0, waiting: 0 });
  });

  test("a key runs up to its limit at once", async () => {
    const t = backend();
    for (const n of [1, 2, 3, 4])
      await t.mutation(work.add, { key: "team", label: `j${n}`, limit: 3 });
    expect(await t.query(work.started, {})).toEqual(["j1", "j2", "j3"]);
    await t.mutation(work.setLimit, { key: "team", limit: 4 });
    expect(await t.query(work.started, {})).toEqual(["j1", "j2", "j3", "j4"]);
  });

  test("under a shared total, keys take turns", async () => {
    const t = backend();
    await t.mutation(work.setTotal, { limit: 2 });
    for (const n of [1, 2, 3, 4])
      await t.mutation(work.add, { key: "big", label: `big-${n}`, limit: 10 });
    await t.mutation(work.add, { key: "small", label: "small-1", limit: 10 });
    expect(await t.query(work.started, {})).toEqual(["big-1", "big-2"]);
    // The big key was served last, so the small key's work goes next.
    await t.mutation(work.done, { label: "big-1" });
    expect(await t.query(work.started, {})).toEqual(["big-1", "big-2", "small-1"]);
    await t.mutation(work.done, { label: "big-2" });
    expect(await t.query(work.started, {})).toEqual(["big-1", "big-2", "small-1", "big-3"]);
    expect(await t.query(work.status, { key: "big" })).toMatchObject({
      running: 1,
      waiting: 1,
      globalLimit: 2,
      globalRunning: 2,
    });
  });

  test("raising or removing the shared total starts waiting work", async () => {
    const t = backend();
    await t.mutation(work.setTotal, { limit: 1 });
    await t.mutation(work.add, { key: "a", label: "a1", limit: 5 });
    await t.mutation(work.add, { key: "b", label: "b1", limit: 5 });
    await t.mutation(work.add, { key: "c", label: "c1", limit: 5 });
    expect(await t.query(work.started, {})).toEqual(["a1"]);
    await t.mutation(work.setTotal, { limit: 2 });
    expect(await t.query(work.started, {})).toEqual(["a1", "b1"]);
    await t.mutation(work.setTotal, { limit: null });
    expect(await t.query(work.started, {})).toEqual(["a1", "b1", "c1"]);
  });

  test("releasing waiting work cancels it, and releasing twice does nothing", async () => {
    const t = backend();
    await t.mutation(work.add, { key: "k", label: "first" });
    const second = await t.mutation(work.add, { key: "k", label: "second" });
    await t.mutation(work.add, { key: "k", label: "third" });
    expect(await t.mutation(work.cancel, { itemId: second })).toBe(true);
    expect(await t.mutation(work.cancel, { itemId: second })).toBe(false);
    expect(await t.mutation(work.cancel, { itemId: "not-an-id" })).toBe(false);
    await t.mutation(work.done, { label: "first" });
    expect(await t.query(work.started, {})).toEqual(["first", "third"]);
  });

  test("work already running counts against the limits without being started again", async () => {
    const t = backend();
    await t.mutation(work.setTotal, { limit: 2 });
    await t.mutation(work.addRunning, { key: "old", label: "old-1" });
    await t.mutation(work.add, { key: "old", label: "old-2", limit: 1 });
    await t.mutation(work.add, { key: "new", label: "new-1", limit: 1 });
    await t.mutation(work.add, { key: "other", label: "other-1", limit: 1 });
    expect(await t.query(work.started, {})).toEqual(["old-1", "new-1"]);
    await t.mutation(work.done, { label: "old-1" });
    expect(await t.query(work.started, {})).toEqual(["old-1", "new-1", "other-1"]);
  });

  test("lists every item, waiting or running, oldest first, a page at a time", async () => {
    const t = backend();
    for (const label of ["a", "b", "c"]) await t.mutation(work.add, { key: "k", label });
    type Item = { key: string; running: boolean; context: { label: string }; createdAt: number };
    const first: Item[] = await t.query(work.items, { limit: 2 });
    expect(first.map((item) => [item.context.label, item.running])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    const rest: Item[] = await t.query(work.items, { after: first[1]!.createdAt, limit: 2 });
    expect(rest.map((item) => item.context.label)).toEqual(["c"]);
    await t.mutation(work.done, { label: "a" });
    const left: Item[] = await t.query(work.items, { limit: 10 });
    expect(left.map((item) => item.key)).toEqual(["k", "k"]);
  });

  test("a limit below 1 is refused", async () => {
    const t = backend();
    await expect(t.mutation(work.add, { key: "k", label: "x", limit: 0 })).rejects.toThrow(/limit/);
    await expect(t.mutation(work.setTotal, { limit: 1.5 })).rejects.toThrow(/total/);
  });
});
