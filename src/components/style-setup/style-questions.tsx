"use client";

import {
  CAPTION_SIZES,
  type CaptionSize,
  colorProblem,
  type Feel,
  FEELS,
  type Pace,
  PACES,
  STYLE_QUESTIONS,
  type StyleAnswers,
} from "@takewon/automation-core";
import { type FormEvent, useId, useState } from "react";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** One question as a row of choices, each with a short line saying what it suits. */
function Choices<T extends string>({
  name,
  question,
  values,
  options,
  value,
  onChange,
}: {
  name: string;
  question: string;
  values: readonly T[];
  options: Record<T, { label: string; hint: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-2" data-question={name}>
      <legend className="mb-2 text-base font-medium" id={id}>
        {question}
      </legend>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as T)}
        aria-labelledby={id}
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {values.map((option) => {
          const picked = option === value;
          return (
            <RadioGroupPrimitive.Item
              key={option}
              value={option}
              className={cn(
                "focus-visible:ring-ring/50 flex flex-col items-start gap-0.5 rounded-xl px-4 py-3 text-left outline-none transition-colors focus-visible:ring-3",
                picked ? "bg-foreground text-background" : "bg-surface hover:bg-muted",
              )}
            >
              <span className="text-sm font-medium">{options[option].label}</span>
              <span
                className={cn("text-xs", picked ? "text-background/75" : "text-muted-foreground")}
              >
                {options[option].hint}
              </span>
            </RadioGroupPrimitive.Item>
          );
        })}
      </RadioGroup>
    </fieldset>
  );
}

/**
 * The four questions, for a team with no website or guide to read: how videos should
 * feel, how fast they move, how big captions are, and the main colour.
 */
export function StyleQuestions({
  initial,
  onDone,
}: {
  initial?: Partial<StyleAnswers>;
  onDone: (answers: StyleAnswers) => void;
}) {
  const [feel, setFeel] = useState<Feel>(initial?.feel ?? "calm");
  const [pace, setPace] = useState<Pace>(initial?.pace ?? "medium");
  const [captions, setCaptions] = useState<CaptionSize>(initial?.captions ?? "big");
  const [color, setColor] = useState(initial?.color ?? "#5B3DF5");
  const problem = colorProblem(color);
  const colorId = useId();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problem) return;
    onDone({ feel, pace, captions, color: color.trim() });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-8" aria-label="Four questions">
      <Choices
        name="feel"
        question={STYLE_QUESTIONS.feel.question}
        values={FEELS}
        options={STYLE_QUESTIONS.feel.options}
        value={feel}
        onChange={setFeel}
      />
      <Choices
        name="pace"
        question={STYLE_QUESTIONS.pace.question}
        values={PACES}
        options={STYLE_QUESTIONS.pace.options}
        value={pace}
        onChange={setPace}
      />
      <Choices
        name="captions"
        question={STYLE_QUESTIONS.captions.question}
        values={CAPTION_SIZES}
        options={STYLE_QUESTIONS.captions.options}
        value={captions}
        onChange={setCaptions}
      />
      <div className="flex flex-col gap-2" data-question="color">
        <label htmlFor={colorId} className="text-base font-medium">
          {STYLE_QUESTIONS.color.question}
        </label>
        <div className="flex items-center gap-3">
          <input
            type="color"
            aria-label="Pick a colour"
            value={problem ? "#5b3df5" : color}
            onChange={(event) => setColor(event.target.value.toUpperCase())}
            className="size-9 shrink-0 cursor-pointer rounded-lg bg-transparent"
          />
          <Input
            id={colorId}
            value={color}
            onChange={(event) => setColor(event.target.value)}
            aria-invalid={problem ? true : undefined}
            className="w-32 font-mono"
          />
        </div>
        {problem && <p className="text-destructive text-sm">{problem}</p>}
      </div>
      <div>
        <Button type="submit" disabled={Boolean(problem)}>
          Show my style board
        </Button>
      </div>
    </form>
  );
}
