/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    queue: {
      enqueue: FunctionReference<
        "mutation",
        "internal",
        {
          context: any;
          handle: string;
          key: string;
          limit?: number;
          running?: boolean;
        },
        string,
        Name
      >;
      listItems: FunctionReference<
        "query",
        "internal",
        { after?: number; limit: number },
        Array<{
          context: any;
          createdAt: number;
          itemId: string;
          key: string;
          running: boolean;
        }>,
        Name
      >;
      release: FunctionReference<
        "mutation",
        "internal",
        { itemId: string },
        boolean,
        Name
      >;
      setGlobalLimit: FunctionReference<
        "mutation",
        "internal",
        { limit: number | null },
        null,
        Name
      >;
      setLimit: FunctionReference<
        "mutation",
        "internal",
        { key: string; limit: number },
        null,
        Name
      >;
      status: FunctionReference<
        "query",
        "internal",
        { key: string },
        {
          globalLimit: number | null;
          globalRunning: number;
          limit: number | null;
          running: number;
          waiting: number;
        },
        Name
      >;
    };
  };
