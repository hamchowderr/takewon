# convex-fair-queue

A [Convex](https://convex.dev) component that limits how much work each key has going at
once. A key is whatever should not crowd out the others: a team, a user, a chat channel.
Built for [takewon](https://takewon.com), its first user.

- Each key has its own limit. Work over it waits, and never holds up another key's work.
- A key with limit 1 runs its work one at a time, in the order it was added.
- An optional shared total caps all keys together. Under it, keys take turns: the key
  served longest ago goes next, and a key that starts waiting goes ahead of keys just
  served, so one key's big batch cannot hold up everyone else.
- Work keeps its place until you release it, not when a function returns, so it can cover
  work that finishes later, such as a request answered by a webhook.
- Limits and the shared total can change at any time; raising one starts waiting work at
  once.

[Workpool](https://www.convex.dev/components/workpool) limits a whole pool. Use this
component when the limit is per key, and start the actual work from your start mutation
with Workpool or the scheduler.

## Install

```sh
npm install convex-fair-queue
```

```ts
// convex/convex.config.ts
import { defineApp } from "convex/server";
import fairQueue from "convex-fair-queue/convex.config";

const app = defineApp();
app.use(fairQueue);
export default app;
```

## Use

```ts
import { FairQueue, vStartArgs } from "convex-fair-queue";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation } from "./_generated/server";

const queue = new FairQueue(components.fairQueue);

// Called by the queue when the job's turn comes.
export const startJob = internalMutation({
  args: vStartArgs(v.object({ jobId: v.id("jobs") })),
  handler: async (ctx, { itemId, context }) => {
    await ctx.db.patch(context.jobId, { status: "running", queueItemId: itemId });
    // Start the real work here, with Workpool or ctx.scheduler.
  },
});

export const addJob = mutation({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    const jobId = await ctx.db.insert("jobs", { teamId: args.teamId, status: "waiting" });
    const itemId = await queue.enqueue(
      ctx,
      internal.jobs.startJob,
      { jobId },
      {
        key: args.teamId,
        limit: 3,
      },
    );
    await ctx.db.patch(jobId, { queueItemId: itemId });
  },
});

// When the job is done, failed or cancelled, free its place:
await queue.release(ctx, job.queueItemId);
```

`enqueue` may call your start mutation before it returns, so the start mutation gets the
item's id in its arguments.

| Method                                                    | What it does                                                                                                                                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enqueue(ctx, start, context, { key, limit?, running? })` | Adds work. `limit` sets the key's limit (1 when never set). `running: true` counts work that is already running without starting it, for taking in work from before the queue was used. |
| `release(ctx, itemId)`                                    | Frees the item's place, or cancels it if it was still waiting. False when it was already released.                                                                                      |
| `setLimit(ctx, key, limit)`                               | Changes one key's limit.                                                                                                                                                                |
| `setGlobalLimit(ctx, limit)`                              | Sets the shared total, or `null` for none.                                                                                                                                              |
| `status(ctx, key)`                                        | The key's limit, running and waiting counts, and the shared total.                                                                                                                      |

To apply a shared total to some keys and not others, install the component twice under
different names and put each key's work in the right one.

## Testing

```ts
import { convexTest } from "convex-test";
import fairQueue from "convex-fair-queue/test";

const t = convexTest(schema, modules);
fairQueue.register(t);
```

## License

See LICENSE.
