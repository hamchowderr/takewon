import {
  createFunctionHandle,
  type FunctionReference,
  type FunctionReturnType,
  type GenericDataModel,
  type GenericMutationCtx,
  type GenericQueryCtx,
} from "convex/server";
import { type Validator, v } from "convex/values";

import type { ComponentApi } from "../component/_generated/component.js";

type RunQuery = Pick<GenericQueryCtx<GenericDataModel>, "runQuery">;
type RunMutation = Pick<GenericMutationCtx<GenericDataModel>, "runMutation">;

type Api = ComponentApi;
export type QueueStatus = FunctionReturnType<Api["queue"]["status"]>;

/** The id of one piece of work in the queue, to release when it is done. */
export type ItemId = string;
/** One item as `listItems` gives it. */
export type QueueItem = FunctionReturnType<Api["queue"]["listItems"]>[number];

/**
 * The arguments the queue calls your start mutation with: the item's id, to release it
 * later, and the context you enqueued it with.
 *
 * ```ts
 * export const start = internalMutation({
 *   args: vStartArgs(v.object({ jobId: v.id("jobs") })),
 *   handler: async (ctx, { itemId, context }) => { ... },
 * });
 * ```
 */
export function vStartArgs<C extends Validator<unknown, "required", string>>(context: C) {
  return { itemId: v.string(), context };
}

type StartMutation<C> = FunctionReference<
  "mutation",
  "internal" | "public",
  { itemId: string; context: C }
>;

/**
 * Limits how much work each key (a team, a user, a channel) has going at once. Work over a
 * key's limit waits its turn without holding up other keys. With a shared total set, keys
 * take turns under it: the key served longest ago goes next.
 *
 * Work holds its place from the moment your start mutation is called until you call
 * `release`, so it can cover work that finishes later, such as a call answered by a webhook.
 *
 * ```ts
 * const queue = new FairQueue(components.fairQueue);
 * const itemId = await queue.enqueue(ctx, internal.automations.jobs.start, { jobId }, {
 *   key: teamId,
 *   limit: 3,
 * });
 * // later, when the job is done, failed or cancelled:
 * await queue.release(ctx, itemId);
 * ```
 */
export class FairQueue {
  constructor(public readonly component: Api) {}

  /**
   * Adds work for a key. Your start mutation is called with `{ itemId, context }` as soon
   * as the key and the shared total have room, which may be inside this call.
   */
  async enqueue<C>(
    ctx: RunMutation,
    start: StartMutation<C>,
    context: C,
    options: {
      key: string;
      /** The most this key may have running at once; kept until changed. 1 when first unset. */
      limit?: number;
      /** Already running: counted now, and `start` is not called. */
      running?: boolean;
    },
  ): Promise<ItemId> {
    const handle = await createFunctionHandle(start);
    return await ctx.runMutation(this.component.queue.enqueue, {
      key: options.key,
      handle,
      context,
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
      ...(options.running ? { running: true } : {}),
    });
  }

  /**
   * Frees the item's place, whether it ran or was still waiting (that cancels it), and starts
   * whatever can go next. False when the item was already released.
   */
  async release(ctx: RunMutation, itemId: ItemId): Promise<boolean> {
    return await ctx.runMutation(this.component.queue.release, { itemId });
  }

  /** Changes how much one key may have running at once. */
  async setLimit(ctx: RunMutation, key: string, limit: number): Promise<void> {
    await ctx.runMutation(this.component.queue.setLimit, { key, limit });
  }

  /** Sets the most all keys together may have running at once, or null for no total. */
  async setGlobalLimit(ctx: RunMutation, limit: number | null): Promise<void> {
    await ctx.runMutation(this.component.queue.setGlobalLimit, { limit });
  }

  /**
   * Every item, waiting or running, oldest first, up to `limit` at a time. Pass the last
   * item's `createdAt` as `after` for the next page.
   */
  async listItems(ctx: RunQuery, options: { after?: number; limit: number }): Promise<QueueItem[]> {
    return await ctx.runQuery(this.component.queue.listItems, {
      limit: options.limit,
      ...(options.after !== undefined ? { after: options.after } : {}),
    });
  }

  /** How much a key has running and waiting, and the shared total. */
  async status(ctx: RunQuery, key: string): Promise<QueueStatus> {
    return await ctx.runQuery(this.component.queue.status, { key });
  }
}
