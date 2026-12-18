"use client";

import { api } from "@convex/_generated/api";
import { formatMoment } from "@takewon/automation-core";
import { Bot } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { SubtitleText, TranscriptDownload } from "./transcript-files";
import { LanguagePicker, ORIGINAL, TranslatedWords } from "./translations";
import { Segmented } from "@/components/ui/segmented";
import { TranscriptWait } from "./transcript-wait";
import { transcriptState } from "./work-status";
import type { FunctionReturnType } from "convex/server";

/** Wraps each place the search words appear in a highlight. */
function marked(text: string, words: string[]): ReactNode {
  if (words.length === 0) return text;
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="rounded-sm bg-amber-200/70 px-0.5 text-inherit">
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

type Item = NonNullable<FunctionReturnType<typeof api.library.library.get>>;
type Translation = FunctionReturnType<typeof api.review.translations.list>[number];

/** The Transcript (or Captions) tab: the lines, searchable, as text, SRT or WebVTT. */
export function WordsTab({
  item,
  translations,
  translation,
  onLanguage,
  shown,
  onShown,
  find,
  onFind,
  now,
  seek,
  sendToSearch,
}: {
  item: Item;
  translations: Translation[];
  translation: Translation | null;
  onLanguage: (language: string) => void;
  shown: "read" | "srt" | "vtt";
  onShown: (shown: "read" | "srt" | "vtt") => void;
  find: string;
  onFind: (find: string) => void;
  now: number;
  seek: (seconds: number) => void;
  sendToSearch: () => void;
}) {
  const pieces = item.pieces;
  const captions = item.captionFormat !== null;
  const wordsReady = item.searchable === "ready" && pieces.length > 0;
  return (
    <section
      className="flex flex-col gap-3"
      aria-label={captions ? "What the captions say" : "What was said"}
    >
      {captions && <CaptionsFor video={item.captionsFor} />}
      {wordsReady && (
        <WordsToolbar
          item={item}
          translations={translations}
          translation={translation}
          onLanguage={onLanguage}
          shown={shown}
          onShown={onShown}
        />
      )}
      {wordsReady && translation && (
        <TranslatedWords
          itemId={item._id}
          translation={translation}
          shown={shown}
          now={now}
          onSeek={captions ? undefined : seek}
          onRemoved={() => onLanguage(ORIGINAL)}
        />
      )}
      {!translation && (
        <OriginalWords
          item={item}
          shown={wordsReady ? shown : "read"}
          find={find}
          onFind={onFind}
          now={now}
          seek={seek}
          sendToSearch={sendToSearch}
        />
      )}
    </section>
  );
}

/** For a caption file: the video it captions, where its lines play. */
function CaptionsFor({ video: captionsFor }: { video: Item["captionsFor"] }) {
  if (!captionsFor) return null;
  return (
    <p className="text-muted-foreground text-sm">
      Captions for{" "}
      <Link
        href={`/library/${captionsFor._id}`}
        className="text-foreground underline-offset-4 hover:underline"
      >
        {captionsFor.shortId} {captionsFor.title}
      </Link>
      . Pick a line to play it there.
    </p>
  );
}

/** The original words: as subtitle text, as lines to search and play, or not read yet. */
function OriginalWords({
  item,
  shown,
  find,
  onFind,
  now,
  seek,
  sendToSearch,
}: {
  item: Item;
  shown: "read" | "srt" | "vtt";
  find: string;
  onFind: (find: string) => void;
  now: number;
  seek: (seconds: number) => void;
  sendToSearch: () => void;
}) {
  const pieces = item.pieces;
  const captions = item.captionFormat !== null;
  if (shown !== "read") return <SubtitleText pieces={pieces} format={shown} />;
  if (item.searchable !== "ready") {
    return <NotRead item={item} captions={captions} sendToSearch={sendToSearch} />;
  }
  const words = find
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 1);
  const shownPieces =
    words.length > 0
      ? pieces.filter((piece) => words.some((word) => piece.text.toLowerCase().includes(word)))
      : pieces;
  return (
    <>
      {pieces.length > 0 && (
        <Input
          value={find}
          onChange={(event) => onFind(event.target.value)}
          placeholder="Find in this file"
          aria-label="Find in what was said"
          className="h-8 w-full"
        />
      )}
      <TranscriptLines
        pieces={pieces}
        shownPieces={shownPieces}
        words={words}
        captions={captions}
        captionsFor={item.captionsFor}
        playing={pieces.findLast((piece) => piece.start <= now)?.start}
        seek={seek}
      />
    </>
  );
}

/** How to show the words, in which language, and the file to download. */
function WordsToolbar({
  item,
  translations,
  translation,
  onLanguage,
  shown,
  onShown,
}: {
  item: Item;
  translations: Translation[];
  translation: Translation | null;
  onLanguage: (language: string) => void;
  shown: "read" | "srt" | "vtt";
  onShown: (shown: "read" | "srt" | "vtt") => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        aria-label="Show the words as"
        className="w-auto"
        value={shown}
        onValueChange={onShown}
        options={[
          { value: "read", label: "Text" },
          { value: "srt", label: "SRT" },
          { value: "vtt", label: "VTT" },
        ]}
      />
      <LanguagePicker
        itemId={item._id}
        translations={translations}
        value={translation ? translation.language : ORIGINAL}
        onValueChange={onLanguage}
      />
      {translation ? (
        translation.status === "ready" && (
          <TranscriptDownload
            pieces={translation.cues}
            title={item.title}
            language={translation.language}
          />
        )
      ) : (
        <TranscriptDownload pieces={item.pieces} title={item.title} />
      )}
    </div>
  );
}

type Piece = Item["pieces"][number];

/** The lines that match the search; each plays from its moment, or opens the video it captions. */
function TranscriptLines({
  pieces,
  shownPieces,
  words,
  captions,
  captionsFor,
  playing,
  seek,
}: {
  pieces: Piece[];
  shownPieces: Piece[];
  words: string[];
  captions: boolean;
  captionsFor: Item["captionsFor"];
  playing: number | undefined;
  seek: (seconds: number) => void;
}) {
  if (shownPieces.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {pieces.length === 0
          ? captions
            ? "There are no captions in this file."
            : "Nothing was said in this file."
          : captions
            ? "Not in these captions."
            : "Not said in this file."}
      </p>
    );
  }
  return (
    <ol className="-mx-3 flex flex-col gap-0.5" data-testid="transcript">
      {shownPieces.map((piece) => {
        const line = (
          <>
            <span className="text-primary w-12 shrink-0 font-medium tabular-nums">
              {formatMoment(piece.start)}
            </span>
            <span>{marked(piece.text, words)}</span>
          </>
        );
        const look = "flex w-full gap-3 rounded-lg px-3 py-2 text-left text-sm";
        return (
          <li key={piece.start}>
            {!captions ? (
              <button
                type="button"
                onClick={() => seek(piece.start)}
                className={cn(look, "hover:bg-surface", playing === piece.start && "bg-surface")}
              >
                {line}
              </button>
            ) : captionsFor ? (
              <Link
                href={`/library/${captionsFor._id}?t=${Math.floor(piece.start)}`}
                className={cn(look, "hover:bg-surface")}
              >
                {line}
              </Link>
            ) : (
              <div className={look}>{line}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Not read yet: still being read, or a button to read it (again). */
function NotRead({
  item,
  captions,
  sendToSearch,
}: {
  item: Item;
  captions: boolean;
  sendToSearch: () => void;
}) {
  if (transcriptState(item.searchable) === "working") {
    // Everything brought in is transcribed by itself; an older file is caught up.
    return captions ? (
      <p className="text-muted-foreground text-sm">Reading the caption file.</p>
    ) : (
      <TranscriptWait since={item.transcriptSince} duration={item.duration} />
    );
  }
  return (
    <div className="bg-surface flex flex-col items-start gap-3 rounded-xl p-5">
      <p className="text-sm">
        {item.searchable === "failed"
          ? `The last try did not work${item.transcriptError ? `: ${item.transcriptError}` : "."}`
          : "The caption file has not been read yet."}
      </p>
      <Button size="sm" variant="secondary" onClick={sendToSearch}>
        <Bot />
        {item.searchable === "failed" ? "Try again" : "Read it"}
      </Button>
      {!captions && (
        <p className="text-muted-foreground text-xs">
          Transcribed once, so you can search what was said.
        </p>
      )}
    </div>
  );
}
