import { FairQueue } from "convex-fair-queue";
import { components } from "../_generated/api";

/**
 * Review posts to a team's chat apps (reviewChatPosts.ts): one at a time per team and app,
 * oldest first, so a thread is started in the chat before its replies.
 */
export const chatQueue = new FairQueue(components.chatQueue);

/**
 * Toolkit jobs of teams on the operator's toolkit that teams share (lib/queue.ts): each team
 * up to its own limit, and every team together up to the toolkit's total, taking turns.
 */
export const sharedToolkitJobs = new FairQueue(components.sharedToolkitJobs);

/** Toolkit jobs of teams on their own toolkit: each team up to its own limit. */
export const ownToolkitJobs = new FairQueue(components.ownToolkitJobs);
