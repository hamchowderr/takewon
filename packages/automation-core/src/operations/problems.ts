/** What stops a draft from running, and the draft as short text for a model to read. */
import { agentStepProblem, agentStepSettings } from "../agent-step";
import { agentToolsOf, agentToolsProblem } from "../agent-tools";
import { type Brand, BRAND_WORDS } from "../brand";
import { graphProblem } from "../graph";
import { type AutomationNode } from "../graph";
import { logicProblem } from "../logic";
import { missingSettingsOf, nodeTypeOf, triggerTypeOf, typeNameOf } from "../registry";
import { scheduleProblem } from "../schedule";
import { followProblem } from "../chain";
import { sameClipsNotes } from "../same-clips";

import { type StarterTrigger } from "../starters";
import { startsByTrigger, triggersOf, triggersProblem, triggersStarting } from "../triggers";
import { referencedSteps, stepsBefore } from "../wiring";
import { type AutomationDraft, hasOtherTriggers } from "./draft";
import { tidyPositions } from "./layout";

export interface DraftProblem {
  /** The step the problem is on, or null when it is about the automation as a whole. */
  nodeId: string | null;
  message: string;
}

/** What stops an Agent step from running as set: its prompt, answer fields or tools. */
function agentProblem(node: AutomationNode): string | null {
  if (node.kind !== "agent") return null;
  return (
    agentStepProblem(agentStepSettings(node.input)) ??
    agentToolsProblem(agentToolsOf(node.input.tools))
  );
}

/** Everything that stops the automation from running, in plain language. Empty when it can. */
export function draftProblems(draft: AutomationDraft, brand: Brand = {}): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const graph = graphProblem(draft.nodes, draft.edges);
  if (graph) problems.push({ nodeId: null, message: graph });
  for (const { trigger } of triggersOf(draft)) {
    if (trigger.kind === "schedule") {
      const schedule = scheduleProblem(trigger.schedule);
      if (schedule) problems.push({ nodeId: null, message: schedule });
    }
    const follow = followProblem(trigger);
    if (follow) problems.push({ nodeId: null, message: follow });
  }
  const triggers = triggersProblem(draft);
  if (triggers) problems.push({ nodeId: null, message: triggers });
  for (const node of draft.nodes) {
    const nodeType = nodeTypeOf(node);
    if (!nodeType) {
      problems.push({ nodeId: node.id, message: `"${typeNameOf(node)}" is not a known step.` });
      continue;
    }
    const before = stepsBefore(node.id, draft.edges).flat();
    for (const id of referencedSteps(node.input)) {
      const other = draft.nodes.find((candidate) => candidate.id === id);
      const title = node.label ?? nodeType.title;
      if (!other) {
        problems.push({
          nodeId: node.id,
          message: `${title} uses a file from a step that is no longer there. Choose where it comes from again.`,
        });
      } else if (!before.includes(id)) {
        problems.push({
          nodeId: node.id,
          message: `${title} uses a file from ${other.label ?? nodeTypeOf(other)?.title ?? id}, which does not run before it. Connect them, or choose another.`,
        });
      }
    }
    const missing = missingSettingsOf(nodeType, node.input, brand);
    const fromBrand = missing.flatMap((name) => nodeType.brand?.[name] ?? []);
    const own = missing.filter((name) => !nodeType.brand?.[name]);
    if (fromBrand.length > 0) {
      problems.push({
        nodeId: node.id,
        message: `${node.label ?? nodeType.title} needs your team's ${fromBrand
          .map((key) => BRAND_WORDS[key])
          .join(" and ")}. Add it on the Brand page.`,
      });
    }
    if (own.length > 0) {
      problems.push({
        nodeId: node.id,
        message: `${node.label ?? nodeType.title} still needs: ${own.join(", ")}.`,
      });
    }
    const logic = own.length === 0 ? (agentProblem(node) ?? logicProblem(node)) : null;
    if (logic)
      problems.push({ nodeId: node.id, message: `${node.label ?? nodeType.title}: ${logic}` });
  }
  return problems;
}

/**
 * The automation as short text, in running order: what starts it, then each step with
 * its id, type, settings, what feeds it, and anything still missing. For a model to read
 * before it changes anything.
 */
export function outline(draft: AutomationDraft, brand: Brand = {}): string {
  const settingsOf = (trigger: StarterTrigger) =>
    JSON.stringify(Object.fromEntries(Object.entries(trigger).filter(([key]) => key !== "kind")));
  const several = hasOtherTriggers(draft);
  const lines = [`Automation "${draft.name}"`];
  if (!several) {
    lines.push(`Starts: ${triggerTypeOf(draft.trigger).type} ${settingsOf(draft.trigger)}`);
  } else {
    // Each trigger starts only the steps it is connected to, and what follows them.
    const byTrigger = startsByTrigger(draft);
    lines.push("Triggers (each run does only what its trigger starts):");
    for (const { id, trigger } of triggersOf(draft)) {
      const starts = byTrigger.get(id) ?? [];
      lines.push(
        `- ${id} [${triggerTypeOf(trigger).type}] ${settingsOf(trigger)} starts ${
          starts.length ? starts.join(", ") : "nothing yet"
        }`,
      );
    }
  }
  const order = tidyPositions(
    draft.nodes.map((node) => node.id),
    draft.edges,
  );
  const sorted = [...draft.nodes].sort(
    (a, b) =>
      (order.get(a.id)?.x ?? 0) - (order.get(b.id)?.x ?? 0) ||
      (order.get(a.id)?.y ?? 0) - (order.get(b.id)?.y ?? 0),
  );
  const problems = draftProblems(draft, brand);
  for (const node of sorted) {
    const sources = draft.edges
      .filter((edge) => edge.target === node.id)
      .map((edge) => (edge.branch ? `${edge.source} (${edge.branch})` : edge.source));
    const issue = problems.find((problem) => problem.nodeId === node.id);
    lines.push(
      `- ${node.id} [${typeNameOf(node)}]${node.label ? ` "${node.label}"` : ""} from ${
        sources.length
          ? sources.join(", ")
          : several
            ? triggersStarting(draft, node.id).join(", ") || "no trigger"
            : "the start"
      } settings ${JSON.stringify(node.input)}${issue ? ` PROBLEM: ${issue.message}` : ""}`,
    );
  }
  for (const problem of problems.filter((entry) => entry.nodeId === null)) {
    lines.push(`PROBLEM: ${problem.message}`);
  }
  for (const note of sameClipsNotes(draft.nodes, draft.edges)) lines.push(`NOTE: ${note}`);
  return lines.join("\n");
}
