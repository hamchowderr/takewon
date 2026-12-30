"use client";

import {
  type AutomationDraft,
  type AutomationNode,
  type Brand,
  canFailOver,
  clipsKeepShape,
  creatorFolderFills,
  FAILURE_WAY,
  followShapeLine,
  stepsBefore,
  triggersOf,
  triggerTypeOf,
  valueSources,
} from "@takewon/automation-core";

import type { Id } from "@convex/_generated/dataModel";
import { nodeTitle } from "@/lib/automations";

import type { TriggerSet } from "./editor-triggers";
import type { StepFlowNode } from "./flow-nodes";
import { NodePanel } from "./node-panel";
import { StepTest } from "./step-test";

/** Kinds of step that can be tried on their own from the step's settings. */
const TESTABLE = new Set<AutomationNode["kind"]>([
  "step",
  "clips",
  "moments",
  "carousel",
  "chapters",
  "broll",
  "broll-plan",
  "motion-plan",
  "motion",
  "sound-effects",
  "cleanup",
  "footage-check",
  "subtitles",
  "agent",
]);

/** A chosen step's settings on the editor's right, and a test of it when it can have one. */
export function StepSettings({
  selected,
  automationId,
  brand,
  music,
  captions,
  show,
  revision,
  draft,
  stepNodes,
  triggers,
  testRunId,
  onTestStarted,
  onChange,
  onRemove,
  onDuplicate,
  onAddOnFailure,
}: {
  selected: StepFlowNode;
  automationId: Id<"automations">;
  brand: Brand;
  music: { name: string; file: string }[];
  captions: Parameters<typeof NodePanel>[0]["captions"];
  show: Parameters<typeof NodePanel>[0]["show"];
  revision: number;
  draft: AutomationDraft;
  stepNodes: StepFlowNode[];
  triggers: TriggerSet;
  testRunId: Id<"runs"> | undefined;
  onTestStarted: (runId: Id<"runs">) => void;
  onChange: (patch: Partial<StepFlowNode["data"]["node"]>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onAddOnFailure: () => void;
}) {
  return (
    <>
      <NodePanel
        automationId={automationId}
        brand={brand}
        music={music}
        captions={captions}
        show={show}
        key={`${selected.id}:${revision}`}
        node={selected.data.node}
        before={stepsBefore(selected.id, draft.edges)
          .flat()
          .flatMap((id) => stepNodes.find((node) => node.id === id) ?? [])
          .map((node) => node.data.node)}
        startGivesFile={triggersOf(triggers).some(
          (each) => triggerTypeOf(each.trigger).gives === "file",
        )}
        setByTrigger={creatorFolderFills(
          selected.data.node,
          triggersOf(triggers).map(({ trigger }) => trigger),
        )}
        filled={{
          ...Object.fromEntries(
            valueSources(
              { ...selected.data.node, position: selected.position },
              draft.nodes,
              draft.edges,
            ).map(({ field, value, from }) => [
              field,
              `Automatic. Uses the ${value} from ${nodeTitle(from)}. Fill it in to use your own instead.`,
            ]),
          ),
          ...followShapeLine(
            { ...selected.data.node, position: selected.position },
            draft.nodes,
            draft.edges,
          ),
        }}
        feedsFollow={clipsKeepShape(selected.id, draft.nodes, draft.edges)}
        onChange={onChange}
        onRemove={onRemove}
        onDuplicate={onDuplicate}
        waitsFor={draft.edges
          .filter((edge) => edge.target === selected.id)
          .flatMap((edge) => {
            const source = draft.nodes.find((n) => n.id === edge.source);
            return source ? [nodeTitle(source)] : [];
          })}
        {...(canFailOver(selected.data.node.kind)
          ? {
              failSteps: draft.edges
                .filter((edge) => edge.source === selected.id && edge.branch === FAILURE_WAY)
                .flatMap((edge) => {
                  const target = draft.nodes.find((n) => n.id === edge.target);
                  return target ? [nodeTitle(target)] : [];
                }),
              onAddOnFailure,
            }
          : {})}
      />
      {TESTABLE.has(selected.data.node.kind) && (
        <StepTest
          key={selected.id}
          automationId={automationId}
          node={selected.data.node}
          runId={testRunId}
          onStarted={onTestStarted}
        />
      )}
    </>
  );
}
