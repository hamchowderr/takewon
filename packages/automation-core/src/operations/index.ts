/**
 * The changes that can be made to an automation, as plain data. The canvas and the agent
 * both build automations out of these, so anything one can do the other can too, and a
 * change is checked the same way wherever it comes from.
 */
export {
  type AutomationDraft,
  type Operation,
  OperationError,
  type StepsOnClipboard,
} from "./draft";
export { bridgeEdges, newNodeId, tidyPositions } from "./layout";
export { copySteps, pasteSteps } from "./clipboard";
export { applyOperation, applyOperations } from "./apply";
export { type DraftProblem, draftProblems, outline } from "./problems";
