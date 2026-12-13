"use client";

/**
 * The words said in the files an Approval step was handed, for an approval set to let the
 * reviewer fix them. Like a transcript editor: click a word, type the right one, press
 * Enter. Each line starts at the time it was said. The fixes go with the approval.
 */
import { type KnownWord, segmentsFromWords } from "@takewon/automation-core";
import { Fragment, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type WordFix = { file: number; word: number; text: string };

export type FileWords = { url: string; words: KnownWord[] };

/** "0:27", "1:04:09". */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The file's name from its address, for a step shown more than one file. */
function nameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? url);
  } catch {
    return url;
  }
}

/** Each line of a file's words, with the place of each word in the file. */
function linesOf(words: KnownWord[]) {
  // segmentsFromWords leaves out blank and untimed words; skip them the same way.
  const kept = words.flatMap((word, at) =>
    word.text.trim() && Number.isFinite(word.start) && Number.isFinite(word.end) ? [at] : [],
  );
  let next = 0;
  return segmentsFromWords(words).map((segment) => ({
    start: segment.start,
    words: segment.words.map((word) => ({ text: word.word, at: kept[next++] })),
  }));
}

export function WordFixes({
  files,
  fixes,
  disabled,
  onChange,
}: {
  files: FileWords[];
  fixes: WordFix[];
  disabled?: boolean;
  onChange: (fixes: WordFix[]) => void;
}) {
  const [editing, setEditing] = useState<{ file: number; word: number } | null>(null);
  const [typed, setTyped] = useState("");
  const fixed = (file: number, word: number) =>
    fixes.find((fix) => fix.file === file && fix.word === word);

  function save() {
    if (!editing) return;
    const original = files[editing.file]?.words[editing.word]?.text ?? "";
    const text = typed.replace(/\s+/g, " ").trim();
    const others = fixes.filter((fix) => !(fix.file === editing.file && fix.word === editing.word));
    onChange(text === original ? others : [...others, { ...editing, text }]);
    setEditing(null);
  }

  return (
    <div className="flex flex-col gap-4" data-word-fixes>
      <p className="text-muted-foreground text-sm">
        Click a word to fix it. The captions show the fixed words at the same times.
        {fixes.length > 0 && ` ${fixes.length} ${fixes.length === 1 ? "word" : "words"} fixed.`}
      </p>
      {files.map((file, fileIndex) => (
        <section key={file.url} className="flex flex-col gap-2">
          {files.length > 1 && <h4 className="text-sm font-medium">{nameOf(file.url)}</h4>}
          <ol className="bg-muted/40 flex max-h-80 flex-col gap-1.5 overflow-y-auto rounded-lg p-3 text-sm leading-relaxed">
            {linesOf(file.words).map((line) => (
              <li key={line.start} className="flex gap-3">
                <span className="text-muted-foreground w-10 shrink-0 font-mono text-xs leading-6 tabular-nums">
                  {clock(line.start)}
                </span>
                <span className="min-w-0">
                  {line.words.map((word) => {
                    const fix = fixed(fileIndex, word.at);
                    if (editing?.file === fileIndex && editing.word === word.at) {
                      return (
                        <Fragment key={word.at}>
                          <Input
                            autoFocus
                            value={typed}
                            aria-label={`Fix “${word.text}”`}
                            className="inline-flex h-6 w-40 px-1.5 align-middle text-sm"
                            onChange={(event) => setTyped(event.target.value)}
                            onBlur={save}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") save();
                              if (event.key === "Escape") setEditing(null);
                            }}
                          />{" "}
                        </Fragment>
                      );
                    }
                    return (
                      <Fragment key={word.at}>
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={
                            fix ? `“${fix.text}”, fixed from “${word.text}”` : `Fix “${word.text}”`
                          }
                          title={fix ? `Was “${word.text}”` : undefined}
                          className={cn(
                            "hover:bg-accent rounded px-0.5 transition-colors",
                            fix && "text-primary underline decoration-dotted underline-offset-4",
                            fix?.text === "" && "line-through",
                          )}
                          onClick={() => {
                            setEditing({ file: fileIndex, word: word.at });
                            setTyped(fix?.text ?? word.text);
                          }}
                        >
                          {fix ? fix.text || word.text : word.text}
                        </button>{" "}
                      </Fragment>
                    );
                  })}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
