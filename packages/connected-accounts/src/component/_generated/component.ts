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
    lock: {
      acquire: FunctionReference<
        "mutation",
        "internal",
        { key: string; leaseMs: number },
        { lease: string } | { heldForMs: number; lease: null },
        Name
      >;
      holds: FunctionReference<
        "query",
        "internal",
        { key: string; lease: string },
        boolean,
        Name
      >;
      release: FunctionReference<
        "mutation",
        "internal",
        { key: string; lease: string },
        boolean,
        Name
      >;
    };
  };
