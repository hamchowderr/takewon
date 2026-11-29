"use client";

import { useQueries } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useEffect } from "react";

/**
 * A query for something on the side of a page, such as a count or whether a menu entry
 * shows: if it fails, for instance because a busy server ran it past its time limit, the
 * caller gets `undefined`, as while it loads, instead of the whole page giving way to its
 * error screen. The subscription stays open, so the next answer the server sends is used.
 * Only for things the page works without; a page's own data should still fail loudly.
 */
export function useQuietQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
): FunctionReturnType<Query> | undefined {
  const result = useQueries(args === "skip" ? {} : { value: { query, args } }).value;
  const failed = result instanceof Error ? result : null;
  useEffect(() => {
    if (failed) console.warn("A side query failed; carrying on without it.", failed);
  }, [failed]);
  return failed ? undefined : (result as FunctionReturnType<Query> | undefined);
}
