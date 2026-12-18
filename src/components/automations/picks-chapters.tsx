"use client";

import { type Chapter, clock, showNotes, youtubeChapters } from "@takewon/automation-core";
import { Check, Copy, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { type RunStep } from "./picks-parts";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ChaptersSection({ title, step }: { title: string; step: RunStep }) {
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
export function CutawaysSection({ title, step }: { title: string; step: RunStep }) {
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
