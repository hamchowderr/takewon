"use client";

import { type AutomationEdge, type AutomationNode } from "@takewon/automation-core";

import { nodeTitle } from "@/lib/automations";

import type { RunDetails } from "./run-steps";

import { ChaptersSection, CutawaysSection } from "./picks-chapters";
import { clipShape, MomentsSection } from "./picks-moments";
import type { RunStep } from "./picks-parts";
import { CleanupSection, DisclosureSection, FootageSection, SubtitlesSection } from "./picks-steps";

/** Whether a step of each kind has picked anything to show yet. */
const HAS_PICKS: Partial<Record<AutomationNode["kind"], (step: RunStep) => boolean>> = {
  moments: (step) => Boolean(step.moments?.length),
  chapters: (step) => Boolean(step.chapters?.length),
  broll: (step) => Boolean(step.cutaways?.length),
  cleanup: (step) => Boolean(step.cleaned?.length),
  "footage-check": (step) => Boolean(step.footage?.files.length),
  subtitles: (step) => step.status === "done" && Boolean(step.subtitles?.length),
};

/** A step's picks are shown once its kind has picked something, or it has disclosures. */
export function hasPicks(kind: AutomationNode["kind"], step: RunStep): boolean {
  return HAS_PICKS[kind]?.(step) === true || Boolean(step.disclosures?.length);
}

/** The section for one step's picks, by the kind of step. */
function PickSection({
  node,
  step,
  run,
  busy,
  onFindMore,
}: {
  node: AutomationNode;
  step: RunStep;
  run: RunDetails;
  busy: boolean;
  onFindMore: () => void;
}) {
  const title = nodeTitle(node);
  switch (node.kind) {
    case "moments": {
      const active = run.status === "running" || run.status === "waiting";
      return (
        <MomentsSection
          title={title}
          shape={clipShape(node, run.nodes as AutomationNode[], run.edges as AutomationEdge[])}
          step={step}
          canFindMore={!active && !run.testOf}
          busy={busy}
          onFindMore={onFindMore}
        />
      );
    }
    case "broll":
      return <CutawaysSection title={title} step={step} />;
    case "cleanup":
      return <CleanupSection title={title} step={step} />;
    case "footage-check":
      return <FootageSection title={title} step={step} />;
    case "subtitles":
      return <SubtitlesSection title={title} step={step} />;
    default:
      return step.disclosures?.length ? (
        <DisclosureSection title={title} step={step} />
      ) : (
        <ChaptersSection title={title} step={step} />
      );
  }
}

/**
 * What the Best Moments and Chapters steps of a run picked: the moments with their clips,
 * and the chapters to copy into a description or download as show notes. Nothing shows
 * until a step has picked something.
 */
export function PicksPanel({
  run,
  busy,
  onFindMore,
}: {
  run: RunDetails;
  busy: boolean;
  /** Runs the automation again on the same video; moments already picked are skipped. */
  onFindMore: () => void;
}) {
  const nodes = run.nodes as AutomationNode[];
  const shown = run.steps.flatMap((step) => {
    const node = nodes.find((candidate) => candidate.id === step.nodeId);
    return node && hasPicks(node.kind, step) ? [{ node, step }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <div className="grid gap-4">
      {shown.map(({ node, step }) => (
        <PickSection
          key={step._id}
          node={node}
          step={step}
          run={run}
          busy={busy}
          onFindMore={onFindMore}
        />
      ))}
    </div>
  );
}
