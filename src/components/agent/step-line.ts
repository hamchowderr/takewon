import type { StepCall, StepLine, StepResult } from "@/components/agent/turn-steps";

import { resultWords } from "./tool-results";
import { toolWords } from "./tool-words";

/**
 * One thing the agent did, as plain words with short facts under it once it is done:
 * never the tool's name or its raw input and output. The chat groups these into one
 * folding list per turn (components/chat/turn-steps.tsx).
 */
export function stepLine(call: StepCall, result: StepResult | undefined): StepLine {
  const words = toolWords(call.name, call.args);
  const facts = result && !result.isError ? resultWords(call.name, result.result) : [];
  return { title: words.title, facts };
}
