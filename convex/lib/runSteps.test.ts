import { expect, test } from "vitest";
import type { QueryCtx } from "../_generated/server";
import { stepAt, stepsByNode } from "./runSteps";

// A run's steps, looked up by the node each one runs.

test("finds a run's steps by node, reading at most 200", async () => {
  const asked: { runId?: string; limit?: number } = {};
  const rows = [
    { nodeId: "cut", status: "done" },
    { nodeId: "caption", status: "running" },
  ];
  const ctx = {
    db: {
      query: () => ({
        withIndex: (_name: string, range: (q: unknown) => unknown) => {
          range({ eq: (_field: string, value: string) => (asked.runId = value) });
          return {
            take: async (limit: number) => {
              asked.limit = limit;
              return rows;
            },
          };
        },
      }),
    },
  } as unknown as QueryCtx;
  const byNode = await stepsByNode(ctx, "run-1" as never);
  expect(asked).toEqual({ runId: "run-1", limit: 200 });
  expect(byNode.get("caption")).toMatchObject({ status: "running" });
  expect([...byNode.keys()]).toEqual(["cut", "caption"]);
});

test("a step at a stage comes with its run, until either moves on", async () => {
  const rows: Record<string, unknown> = {
    s1: { _id: "s1", runId: "r1", status: "running", stage: "translate" },
    r1: { _id: "r1", status: "running" },
  };
  const ctx = { db: { get: async (id: string) => rows[id] ?? null } } as unknown as QueryCtx;
  const at = (stage: string, live?: boolean) =>
    stepAt(ctx, "s1" as never, stage, live === undefined ? {} : { live });
  expect(await at("translate")).toMatchObject({ step: { _id: "s1" }, run: { _id: "r1" } });
  expect(await at("render")).toBeNull();
  rows.r1 = { _id: "r1", status: "failed" };
  expect(await at("translate")).toBeNull();
  expect(await at("translate", false)).toMatchObject({ run: { status: "failed" } });
  rows.s1 = { _id: "s1", runId: "r1", status: "done", stage: "translate" };
  expect(await at("translate", false)).toBeNull();
});
