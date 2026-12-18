"use client";

import { useState } from "react";

import { Textarea } from "@/components/ui/textarea";

import { KitField, KitSection } from "./kit-layout";

/** The most words, and the longest one, the backend keeps (convex/lib/spelling.ts). */
const MAX_WORDS = 50;
const MAX_LENGTH = 50;

/** The words typed, one per line, without blank lines or spaces around them. */
function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * The team's words to spell right, one per line: names and terms its videos use that
 * speech recognition would mishear. Transcripts and captions are made with them.
 */
export function SpellingWords({
  words,
  onChange,
  disabled,
}: {
  words: readonly string[];
  onChange: (words: string[]) => void;
  disabled?: boolean;
}) {
  // Kept as typed, so a blank line being written is not taken away under the cursor. When
  // the kit changes from outside (Undo changes, a save), the box follows it.
  const [text, setText] = useState(words.join("\n"));
  if (linesOf(text).join("\n") !== words.join("\n")) setText(words.join("\n"));
  const lines = linesOf(text);
  const tooLong = lines.find((line) => line.length > MAX_LENGTH);
  const tooMany = lines.length > MAX_WORDS;
  const problem = tooMany
    ? `Keep up to ${MAX_WORDS} words. This list has ${lines.length}.`
    : tooLong
      ? `Keep each one to ${MAX_LENGTH} characters.`
      : null;

  return (
    <KitSection
      title="Words To Spell Right"
      columns={1}
      description="Names and terms your videos use that are easy to mishear, such as your products, your guests or the tools you teach. Transcripts, captions, clips and chapters spell them this way."
      data-spelling-words
    >
      <KitField
        label="One per line"
        htmlFor="kit-spelling"
        description={`Up to ${MAX_WORDS}. Common words need no help. Applies to recordings transcribed from now on.`}
      >
        <Textarea
          id="kit-spelling"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            onChange(linesOf(event.target.value));
          }}
          placeholder={"Claude Code\nRemotion\nVercel AI SDK"}
          rows={5}
          disabled={disabled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "kit-spelling-problem" : undefined}
          spellCheck={false}
          autoComplete="off"
        />
        {problem && (
          <p id="kit-spelling-problem" className="text-destructive text-sm">
            {problem}
          </p>
        )}
      </KitField>
    </KitSection>
  );
}
