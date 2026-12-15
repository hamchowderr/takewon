"use client";

import {
  type AutomationEdge,
  type AutomationNode,
  type Chapter,
  checkedName,
  cleanupSentence,
  footageSummary,
  clipsKeepShape,
  clock,
  frameSize,
  getPlatform,
  languageOf,
  type ScoreParts,
  scoreBand,
  showNotes,
  type SyncResult,
  syncSentence,
  youtubeChapters,
} from "@takewon/automation-core";
import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  Gem,
  ListPlus,
  Magnet,
  Target,
  Waves,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SegmentedButton, SegmentedGroup } from "@/components/ui/segmented";
import { nodeTitle } from "@/lib/automations";

import type { RunDetails } from "./run-steps";

type RunStep = RunDetails["steps"][number];

const VIDEO = /\.(mp4|mov|webm|mkv|m4v)(\?|$)/i;

/** "37 s", "1 min 5 s". */
function length(seconds: number): string {
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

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

/**
 * The subtitle files a Translate Subtitles step wrote: one row per video, one link per
 * language. A video with no speech heard has no files, and the note says so.
 */
function SubtitlesSection({ title, step }: { title: string; step: RunStep }) {
  const files = step.subtitles ?? [];
  const videos = [...new Set(files.map((file) => file.source))];
  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="grid px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-muted-foreground text-xs">
          SRT files to upload beside each video. They are kept in Files under Subtitles.
        </p>
      </header>
      <ul className="grid gap-1 px-4 pb-4">
        {videos.map((video) => {
          const made = files.filter((file) => file.source === video && file.link);
          const name = files.find((file) => file.source === video)?.name ?? "";
          return (
            <li key={video} className="bg-background grid gap-2 rounded-lg px-3 py-2">
              <p className="truncate text-sm">{name.replace(/\.[^.]+\.srt$/, "")}</p>
              {made.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {made.map((file) => (
                    <a
                      key={file.language}
                      href={file.link}
                      target="_blank"
                      rel="noreferrer"
                      download={file.name}
                      className="bg-muted hover:bg-accent flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium"
                    >
                      <Download className="size-3" />
                      {languageOf(file.language)?.name ?? file.language}
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">No speech was heard in this video.</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A take's file code as it reads: "hook02" is "Hook 2". */
function takeName(label: string | null): string {
  if (!label) return "Cleaned video";
  const hook = /^hook0?(\d)$/.exec(label);
  return hook ? `Hook ${hook[1]}` : label === "body" ? "Body" : label;
}

/**
 * What Clean Up Pauses And Retakes took out of each video, how long it was and is now, and
 * the files it made: one cleaned video, or each hook take and the body.
 */
function CleanupSection({ title, step }: { title: string; step: RunStep }) {
  const cleaned = step.cleaned ?? [];
  // The step's files, in the order its plans were made. Once the step is done they are its
  // outputs; while it runs, its cutting jobs' files.
  const files = step.outputs?.length ? step.outputs : step.jobs.flatMap((job) => job.outputs);
  let at = 0;
  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="grid px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-muted-foreground text-xs">No AI: pauses and retakes found by rules.</p>
      </header>
      <ul className="grid gap-1 px-4 pb-4">
        {cleaned.map((one) => {
          const made = one.labels.map((label) => ({ label, url: files[at++] }));
          return (
            <li key={one.source} className="bg-background grid gap-2 rounded-lg px-3 py-2">
              <p className="text-sm">{cleanupSentence(one)}</p>
              <p className="text-muted-foreground text-xs tabular-nums">
                {length(one.before)} down to {length(one.after)}
                {one.jcut ? ` · J-cuts, voice ${one.jcut} frames ahead` : ""}
              </p>
              <LipSync labels={one.labels} sync={one.sync} />
              <div className="flex flex-wrap gap-1.5">
                {made.map(({ label, url }, index) =>
                  url ? (
                    <a
                      key={`${label}-${index}`}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-muted hover:bg-accent rounded-md px-2 py-1 text-xs font-medium"
                    >
                      {takeName(label)}
                    </a>
                  ) : (
                    <span
                      key={`${label}-${index}`}
                      className="bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs"
                    >
                      {takeName(label)}
                    </span>
                  ),
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * What the lip-sync check said about a cleanup's files: one line when every file was in
 * sync, otherwise each file's joins that were off, named by the file.
 */
function LipSync({
  labels,
  sync,
}: {
  labels: (string | null)[];
  sync?: (SyncResult | null)[] | null;
}) {
  if (!sync || sync.length === 0) return null;
  const checked = sync.filter((one): one is SyncResult => one !== null && one.checked > 0);
  if (checked.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        {sync.some((one) => one !== null)
          ? syncSentence({ inSync: null, checked: 0, off: [], worstMs: null })
          : "Lip sync was not checked: it can’t be checked here yet."}
      </p>
    );
  }
  const off = sync
    .map((one, index) => ({ one, name: takeName(labels[index] ?? null) }))
    .filter(({ one }) => one && one.off.length > 0);
  if (off.length === 0) {
    const joins = checked.reduce((sum, one) => sum + one.checked, 0);
    return (
      <p className="text-xs text-emerald-700 dark:text-emerald-400">
        {syncSentence({ inSync: true, checked: joins, off: [], worstMs: null })}
      </p>
    );
  }
  return (
    <ul className="grid gap-0.5 text-xs text-amber-700 dark:text-amber-400" aria-label="Lip sync">
      {off.map(({ one, name }) => (
        <li key={name}>
          {sync.length > 1 ? `${name}: ` : ""}
          {syncSentence(one!)}
        </li>
      ))}
    </ul>
  );
}

/** A file's name from its address: "Boots ad.mp4" from ".../Boots%20ad.mp4?x=1". */
function fileName(url: string): string {
  const last = url.split(/[?#]/)[0].split("/").pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * The paid-ad disclosure a Length Cuts or Hook And Ending Variants step kept in every cut
 * of each video, as it was said, or that none was heard, so the team can have the creator
 * add one before the ads go out.
 */
function DisclosureSection({ title, step }: { title: string; step: RunStep }) {
  const notes = step.disclosures ?? [];
  return (
    <section aria-label={`${title}: paid-ad disclosure`} className="bg-surface rounded-xl">
      <header className="grid px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-muted-foreground text-xs">
          Paid-ad disclosure, found in what was said. No AI.
        </p>
      </header>
      <ul className="grid gap-1 px-4 pb-4">
        {notes.map((note, index) => (
          <li
            key={`${note.source}-${index}`}
            className="bg-background grid gap-1 rounded-lg px-3 py-2"
          >
            <p className="text-muted-foreground truncate text-xs">{fileName(note.source)}</p>
            {note.text ? (
              <p className="text-sm">
                Kept in every cut: <q className="font-medium">{note.text}</q>
              </p>
            ) : (
              <p className="text-sm">
                No disclosure was heard, so the cuts have none. A paid creator&apos;s ad should say
                it is one, like &ldquo;paid partnership with&hellip;&rdquo;.
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What Check Footage found in each file before editing: its size and length, and every
 * problem in plain words, or that it is fine. Says whether the run stopped, and where the
 * note for the creator was left.
 */
function FootageSection({ title, step }: { title: string; step: RunStep }) {
  const footage = step.footage!;
  const bad = footage.files.filter((file) => file.problems.length > 0).length;
  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="grid px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-muted-foreground text-xs text-pretty">
          {footageSummary(footage.files)}{" "}
          {bad > 0 && (footage.stopped ? "Editing did not start. " : "Editing went ahead. ")}
          No AI: measured by your toolkit, judged by rules.
          {footage.note ? ` A note for the creator is in ${footage.note}.` : ""}
        </p>
      </header>
      <ul className="grid gap-1 px-4 pb-4">
        {footage.files.map((file) => {
          const fine = file.problems.length === 0;
          const facts = [
            file.width && file.height ? `${file.width}×${file.height}` : null,
            typeof file.duration === "number" ? length(file.duration) : null,
            typeof file.loudness === "number" ? `${Math.round(file.loudness)} LUFS` : null,
          ].filter(Boolean);
          return (
            <li
              key={file.url}
              className="bg-background grid grid-cols-[auto_1fr] gap-x-3 rounded-lg px-3 py-2"
            >
              {fine ? (
                <CircleCheck className="mt-0.5 size-4 text-emerald-600" aria-label="Fine" />
              ) : (
                <CircleAlert className="mt-0.5 size-4 text-amber-600" aria-label="Needs a look" />
              )}
              <div className="grid gap-1">
                <p className="text-sm font-medium break-all">
                  {checkedName(file)}
                  {facts.length > 0 && (
                    <span className="text-muted-foreground font-normal tabular-nums">
                      {" "}
                      · {facts.join(" · ")}
                    </span>
                  )}
                </p>
                {fine ? (
                  <p className="text-muted-foreground text-xs">Fine to edit.</p>
                ) : (
                  <ul className="grid gap-0.5 text-xs text-pretty">
                    {file.problems.map((problem) => (
                      <li key={problem.kind}>{problem.says}</li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The clips' own width over height: the platform's frame, or the video's when the clips go
 * on to Follow the speaker in their original shape (taken as 16:9 until one loads).
 */
function clipShape(node: AutomationNode, nodes: AutomationNode[], edges: AutomationEdge[]) {
  const size = clipsKeepShape(node.id, nodes, edges)
    ? null
    : frameSize(getPlatform(node.input.platform)?.frame);
  return size ? size.width / size.height : 16 / 9;
}

function MomentsSection({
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

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ChaptersSection({ title, step }: { title: string; step: RunStep }) {
  const [copied, setCopied] = useState(false);
  const all = step.chapters ?? [];
  // One list per video, in the order they reached the step.
  const videos = [...new Set(all.map((chapter) => chapter.source))];
  const chaptersOf = (source: string): Chapter[] =>
    all.filter((chapter) => chapter.source === source);

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        videos.map((v) => youtubeChapters(chaptersOf(v))).join("\n\n"),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy. Select the chapters and copy them instead.");
    }
  }

  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="grid">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-muted-foreground text-xs">
            {all.length} chapters, each starting on a whole sentence. Paste them into a YouTube
            description and they show on the video&apos;s timeline.
            {step.pickNote ? ` ${step.pickNote}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy YouTube chapters"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              download("Show notes.md", videos.map((v) => showNotes(chaptersOf(v))).join("\n"))
            }
          >
            <Download />
            Download show notes
          </Button>
        </div>
      </header>
      <ol className="grid gap-1 px-4 pb-4">
        {all.map((chapter) => (
          <li
            key={`${chapter.source}-${chapter.start}`}
            className="bg-background grid grid-cols-[4.5rem_1fr] gap-x-3 rounded-lg px-3 py-2"
          >
            <span className="text-muted-foreground text-sm tabular-nums">
              {clock(chapter.start)}
            </span>
            <div className="grid gap-1">
              <p className="text-sm font-medium">{chapter.title}</p>
              {chapter.bullets.length > 0 && (
                <ul className="text-muted-foreground list-disc pl-4 text-xs">
                  {chapter.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * What Add B-Roll laid over the video: each cutaway, the words it covers, and where its
 * footage is from. Stock clips name their site and maker and link their page, as the sites
 * ask.
 */
function CutawaysSection({ title, step }: { title: string; step: RunStep }) {
  const cutaways = step.cutaways ?? [];
  return (
    <section aria-label={title} className="bg-surface rounded-xl">
      <header className="grid px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-muted-foreground text-xs">
          {cutaways.length} {cutaways.length === 1 ? "cutaway" : "cutaways"} over the video, while
          the voice carries on.
          {step.pickNote ? ` ${step.pickNote}` : ""}
        </p>
      </header>
      <ol className="grid gap-1 px-4 pb-4">
        {cutaways.map((cut) => (
          <li
            key={`${cut.source}-${cut.start}`}
            className="bg-background grid grid-cols-[6.5rem_1fr] gap-x-3 rounded-lg px-3 py-2"
          >
            <span className="text-muted-foreground text-sm tabular-nums">
              {clock(cut.start)} to {clock(cut.end)}
            </span>
            <div className="grid gap-1">
              <p className="text-sm font-medium">
                {cut.kind === "library" ? (
                  <>
                    {cut.title}{" "}
                    <span className="text-muted-foreground font-normal">
                      · {cut.ref} in your library
                    </span>
                  </>
                ) : (
                  <>
                    {cut.credit ? (
                      <a
                        href={cut.credit.page}
                        target="_blank"
                        rel="noreferrer"
                        className="underline-offset-2 hover:underline"
                      >
                        {cut.title || "Stock clip"}
                      </a>
                    ) : (
                      cut.title || "Stock clip"
                    )}{" "}
                    {cut.credit && (
                      <span className="text-muted-foreground font-normal">
                        · {cut.credit.by ? `${cut.credit.by} on ` : ""}
                        {cut.credit.site}
                      </span>
                    )}
                  </>
                )}
              </p>
              <p
                className="text-muted-foreground line-clamp-2 text-xs text-pretty"
                title={cut.said}
              >
                “{cut.said}”
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
