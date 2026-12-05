"use client";

import {
  CAPTION_SIZES,
  type CaptionSize,
  captionLookFor,
  colorProblem,
  type Feel,
  FEELS,
  getPreset,
  motionFor,
  type Pace,
  PACES,
  STYLE_QUESTIONS,
  STYLE_DEFAULTS,
  type StyleAnswers,
} from "@takewon/automation-core";
import { type FormEvent, useId, useState } from "react";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";
import { CAPTION_EXAMPLE_WORDS } from "@/components/settings/caption-example-words";
import { CaptionLivePreview } from "@/components/settings/caption-preview";
import {
  EXAMPLES,
  ExamplePane,
  motionExample,
  useExample,
  WithExample,
} from "@/components/settings/example-pane";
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
  hover,
}: {
  name: string;
  question: string;
  values: readonly T[];
  options: Record<T, { label: string; hint: string }>;
  value: T;
  onChange: (value: T) => void;
  /** The handlers that show an option's example while it is pointed at or focused. */
  hover: (option: T) => object;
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
              {...hover(option)}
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

type Question = "feel" | "pace" | "captions" | "color";
/** An option under the pointer, as `question:option`. */
type Shown = `feel:${Feel}` | `pace:${Pace}` | `captions:${CaptionSize}`;

/**
 * The example beside the questions: a feel plays the motion preset it picks, a caption size
 * or a colour draws the captions live over the plain example clip. Pace has no clip of its
 * own, so it plays the picked feel and says what the pace changes.
 */
function QuestionExample({
  shown,
  answers,
}: {
  shown: Shown | Question;
  answers: Omit<StyleAnswers, "color"> & { color: string | null };
}) {
  const [question, option] = shown.split(":") as [Question, string | undefined];
  if (question === "feel" || question === "pace") {
    const feel = question === "feel" && option ? (option as Feel) : answers.feel;
    const pace = question === "pace" && option ? (option as Pace) : answers.pace;
    const preset = getPreset(motionFor(feel, pace).preset);
    const name = preset?.name ?? STYLE_QUESTIONS.feel.options[feel].label;
    const label =
      question === "pace"
        ? `Example: ${name}. ${STYLE_QUESTIONS.pace.options[pace].label}: ${STYLE_QUESTIONS.pace.options[pace].hint.toLowerCase()}.`
        : `Example: ${name}`;
    return (
      <ExamplePane src={motionExample(`preset-${motionFor(feel, pace).preset}`)} label={label} />
    );
  }
  const size = question === "captions" && option ? (option as CaptionSize) : answers.captions;
  const color = answers.color ?? STYLE_DEFAULTS.colors.primary;
  return (
    <ExamplePane
      label={`Example: ${STYLE_QUESTIONS.captions.options[size].label} in ${color.toUpperCase()}`}
    >
      <CaptionLivePreview
        look={captionLookFor(size, color, STYLE_DEFAULTS.fonts.body)}
        video={`${EXAMPLES}/captions/plain.mp4`}
        segments={CAPTION_EXAMPLE_WORDS}
      />
    </ExamplePane>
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
  // The answer under the pointer shows its example; otherwise the last question answered.
  const { example, hover } = useExample<Shown>();
  const [last, setLast] = useState<Question>("feel");
  const answer =
    <T,>(question: Question, set: (value: T) => void) =>
    (value: T) => {
      setLast(question);
      set(value);
    };

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problem) return;
    onDone({ feel, pace, captions, color: color.trim() });
  }

  return (
    <WithExample
      example={
        <QuestionExample
          shown={example ?? last}
          answers={{ feel, pace, captions, color: problem ? null : color }}
        />
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-8" aria-label="Four questions">
        <Choices
          name="feel"
          question={STYLE_QUESTIONS.feel.question}
          values={FEELS}
          options={STYLE_QUESTIONS.feel.options}
          value={feel}
          onChange={answer("feel", setFeel)}
          hover={(option) => hover(`feel:${option}`)}
        />
        <Choices
          name="pace"
          question={STYLE_QUESTIONS.pace.question}
          values={PACES}
          options={STYLE_QUESTIONS.pace.options}
          value={pace}
          onChange={answer("pace", setPace)}
          hover={(option) => hover(`pace:${option}`)}
        />
        <Choices
          name="captions"
          question={STYLE_QUESTIONS.captions.question}
          values={CAPTION_SIZES}
          options={STYLE_QUESTIONS.captions.options}
          value={captions}
          onChange={answer("captions", setCaptions)}
          hover={(option) => hover(`captions:${option}`)}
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
              onChange={(event) => answer("color", setColor)(event.target.value.toUpperCase())}
              className="size-9 shrink-0 cursor-pointer rounded-lg bg-transparent"
            />
            <Input
              id={colorId}
              value={color}
              onChange={(event) => answer("color", setColor)(event.target.value)}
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
    </WithExample>
  );
}
