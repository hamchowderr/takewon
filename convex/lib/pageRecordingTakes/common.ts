import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";

export const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** A take's recording can run this long at the agent server: work out the clicks, then record up to two minutes. */
export const TAKE_TIMEOUT_MS = 7 * 60 * 1000;
export const CONVERT_TIMEOUT_MS = 2 * 60 * 1000;
export const SIGN_IN_TIMEOUT_MS = 60 * 1000;
export const LINK_SECONDS = 60 * 60;

export const NOT_SET_UP =
  "The agent is not set up on this dashboard yet, and it is what records pages. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.";

export const aspectOf = (aspect: Doc<"storyboards">["aspect"]) => aspect;
