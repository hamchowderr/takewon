"use client";

import {
  type AutomationEdge,
  type AutomationNode,
  clipsKeepShape,
  clock,
  frameSize,
  getPlatform,
  type ScoreParts,
  scoreBand,
} from "@takewon/automation-core";
import { Gem, ListPlus, Magnet, Target, Waves } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SegmentedButton, SegmentedGroup } from "@/components/ui/segmented";

import { length, type RunStep, VIDEO } from "./picks-parts";

/**
 * The clips' own width over height: the platform's frame, or the video's when the clips go
 * on to Follow the speaker in their original shape (taken as 16:9 until one loads).
 */
export function clipShape(node: AutomationNode, nodes: AutomationNode[], edges: AutomationEdge[]) {
  const size = clipsKeepShape(node.id, nodes, edges)
    ? null
    : frameSize(getPlatform(node.input.platform)?.frame);
  return size ? size.width / size.height : 16 / 9;
}

export function MomentsSection({
  title,
  shape,
  step,
  canFindMore,
  busy,
  onFindMore,
}: {
  title: string;
  /** Width over height of the clips. */
  shape: number;
  step: RunStep;
  canFindMore: boolean;
  busy: boolean;
  onFindMore: () => void;
}) {
  const moments = step.moments ?? [];
  const cutting = step.stage === "cut" && step.status === "running";
  const scored = moments.some((moment) => typeof moment.score === "number");
  const [order, setOrder] = useState<"score" | "video">("score");
  // Each moment keeps its place in the step, since its clip is the job at that place.
  const shown = moments.map((moment, index) => ({ moment, index }));
  if (order === "video") {
    shown.sort(
      (a, b) => a.moment.source.localeCompare(b.moment.source) || a.moment.start - b.moment.start,
    );
  } else if (scored) {
    shown.sort((a, b) => (b.moment.score ?? -1) - (a.moment.score ?? -1) || a.index - b.index);
  }
  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="grid">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-muted-foreground text-xs">
            {moments.length} {moments.length === 1 ? "moment" : "moments"},{" "}
            {order === "video"
              ? "in the order they are said"
              : scored
                ? "highest virality score first"
                : "best first"}
            . Each clip starts and ends on whole words.
            {step.pickNote ? ` ${step.pickNote}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {scored && moments.length > 1 && (
            <SegmentedGroup aria-label="Order clips by">
              <SegmentedButton pressed={order === "score"} onClick={() => setOrder("score")}>
                Highest score
              </SegmentedButton>
              <SegmentedButton pressed={order === "video"} onClick={() => setOrder("video")}>
                Video order
              </SegmentedButton>
            </SegmentedGroup>
          )}
          {canFindMore && (
            <Button variant="outline" size="sm" disabled={busy} onClick={onFindMore}>
              <ListPlus />
              Find more moments
            </Button>
          )}
        </div>
      </header>
      <ol
        className="grid gap-3 px-4 pb-4"
        // Tall clips sit side by side like a feed; wide ones get room to be seen.
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${shape < 1 ? 13 : 18}rem, 1fr))`,
        }}
      >
        {shown.map(({ moment, index }, place) => {
          const job = step.jobs[index];
          const clip = job?.status === "done" ? job.outputs.find((url) => VIDEO.test(url)) : null;
          return (
            <li key={`${moment.source}-${moment.start}`} className="bg-background rounded-lg">
              {clip ? (
                <video
                  playsInline
                  src={clip}
                  controls
                  preload="metadata"
                  style={{ aspectRatio: shape }}
                  className="w-full rounded-t-lg bg-black object-cover"
                />
              ) : (
                <div
                  style={{ aspectRatio: shape }}
                  className="bg-muted text-muted-foreground flex w-full items-center justify-center rounded-t-lg text-xs"
                >
                  {job?.status === "failed"
                    ? "This clip could not be cut"
                    : cutting
                      ? "Cutting…"
                      : "Not cut"}
                </div>
              )}
              <div className="grid gap-1 p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-pretty">
                    <span className="text-muted-foreground tabular-nums">{place + 1}.</span>{" "}
                    {moment.title}
                  </p>
                  {typeof moment.score === "number" && <ViralityScore score={moment.score} />}
                </div>
                <p className="text-muted-foreground text-xs tabular-nums">
                  {clock(moment.start)} to {clock(moment.end)} · {length(moment.end - moment.start)}
                </p>
                {moment.scoreParts && <ScoreBreakdown parts={moment.scoreParts} />}
                {moment.why && <p className="text-xs text-pretty">{moment.why}</p>}
                <p
                  className="text-muted-foreground line-clamp-3 text-xs text-pretty"
                  title={moment.text}
                >
                  “{moment.text}”
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const BAND_STYLE = {
  strong: "bg-emerald-50 text-emerald-700",
  good: "bg-amber-50 text-amber-700",
  fair: "bg-muted text-muted-foreground",
} as const;

/** A clip's virality score, 0 to 99, tinted by how strong it is. */
function ViralityScore({ score }: { score: number }) {
  return (
    <span
      role="img"
      aria-label={`Virality score ${score} out of 99`}
      className={`grid shrink-0 justify-items-center rounded-md px-2 py-1 leading-none ${BAND_STYLE[scoreBand(score)]}`}
    >
      <span className="text-base font-semibold tabular-nums">{score}</span>
      <span className="text-[10px] font-medium">Virality</span>
    </span>
  );
}

const PARTS = [
  { key: "hook", name: "Hook", icon: Magnet },
  { key: "flow", name: "Flow", icon: Waves },
  { key: "value", name: "Value", icon: Gem },
  { key: "fit", name: "Fit", icon: Target },
] as const;

/**
 * What the score is made of: Hook, Flow, Value and Fit, each out of 10, each with its own
 * icon and tinted like the score (green from 8, amber from 6).
 */
function ScoreBreakdown({ parts }: { parts: ScoreParts }) {
  return (
    <ul aria-label="What the score is made of" className="grid grid-cols-2 gap-1">
      {PARTS.map(({ key, name, icon: Icon }) => {
        const value = parts[key];
        return (
          <li
            key={key}
            aria-label={`${name} ${value} out of 10`}
            className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs ${BAND_STYLE[scoreBand(value * 10)]}`}
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="font-medium">{name}</span>
            <span className="ml-auto font-semibold tabular-nums">{value}</span>
          </li>
        );
      })}
    </ul>
  );
}
