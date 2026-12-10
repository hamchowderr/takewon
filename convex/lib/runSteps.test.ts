import { expect, test } from "vitest";
import type { QueryCtx } from "../_generated/server";
import { stepsByNode } from "./runSteps";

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
