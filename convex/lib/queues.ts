import { FairQueue } from "convex-fair-queue";
import { components } from "../_generated/api";

/**
 * Review posts to a team's chat apps (reviewChatPosts.ts): one at a time per team and app,
 * oldest first, so a thread is started in the chat before its replies.
 */
export const chatQueue = new FairQueue(components.chatQueue);
