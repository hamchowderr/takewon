"use client";

import { api } from "@convex/_generated/api";
import {
  BUSINESS_ANSWER_MAX,
  BUSINESS_QUESTIONS,
  type Business,
  type BusinessKey,
} from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";

/** What the agent does with the answers, said once above the first question. */
export const BUSINESS_WHY =
  "The agent reads your answers whenever it works for you: to pick the moments your audience cares about, and to word titles, hooks and calls to action for them.";

/** The example under an answer box, so people see how much to write. */
function BusinessExample({ id, text }: { id: string; text: string }) {
  return (
    <div id={id} className="text-muted-foreground grid gap-1 text-sm text-pretty">
      <span>For example:</span>
      <span className="whitespace-pre-line italic">{text}</span>
    </div>
  );
}

/**
 * Setting up: four questions about the business, one per screen, each with a made-up
 * answer to show how much to write. The answers are saved after each screen, so nothing
 * is lost when someone stops part way. They are edited later on the Agent page, under
 * Knowledge. Someone who cannot change the team's answers goes straight past.
 */
export function BusinessQuestions({
  organizationId,
  stepsBefore,
  stepsTotal,
  onDone,
}: {
  organizationId: string;
  /** Setting-up steps already done before these, for the "Step 3 of 10" line. */
  stepsBefore: number;
  stepsTotal: number;
  onDone: () => void;
}) {
  const saved = useQuery(api.team.business.get, { organizationId });
  const save = useMutation(api.team.business.save);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState<Business>({});
  const [busy, setBusy] = useState(false);

  const cannotEdit = saved !== undefined && !saved.canEdit;
  useEffect(() => {
    if (cannotEdit) onDone();
  }, [cannotEdit, onDone]);

  if (saved === undefined || cannotEdit) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  const question = BUSINESS_QUESTIONS[index]!;
  const valueOf = (key: BusinessKey) => typed[key] ?? saved[key] ?? "";
  const value = valueOf(question.key);
  const last = index === BUSINESS_QUESTIONS.length - 1;
  const hintId = `business-${question.key}-hint`;
  const exampleId = `business-${question.key}-example`;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const answers = Object.fromEntries(
        BUSINESS_QUESTIONS.map(({ key }) => [key, valueOf(key)]),
      ) as Business;
      await save({ organizationId, ...answers });
      if (last) onDone();
      else setIndex(index + 1);
    } catch (caught) {
      toast.error(errorMessage(caught, "Your answer could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-6" onSubmit={onSubmit} aria-label="About your business">
      <p className="text-muted-foreground text-sm">
        Step {stepsBefore + index + 1} of {stepsTotal}
      </p>
      <div className="space-y-2">
        {index === 0 && <p className="text-muted-foreground text-sm text-pretty">{BUSINESS_WHY}</p>}
        <h1 className="text-3xl font-bold text-balance">
          <label htmlFor={`business-${question.key}`}>{question.title}</label>
        </h1>
        <p id={hintId} className="text-muted-foreground text-pretty">
          {question.hint}
        </p>
      </div>
      <Textarea
        key={question.key}
        id={`business-${question.key}`}
        autoFocus
        value={value}
        maxLength={BUSINESS_ANSWER_MAX}
        aria-describedby={`${hintId} ${exampleId}`}
        className="min-h-32"
        {...(question.key === "links"
          ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false }
          : {})}
        onChange={(event) => setTyped({ ...typed, [question.key]: event.target.value })}
      />
      <BusinessExample id={exampleId} text={question.example} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {index > 0 ? (
          <Button type="button" variant="ghost" onClick={() => setIndex(index - 1)}>
            Back
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={onDone}>
            Skip these questions
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {value.trim() ? "Continue" : "Continue without this"}
          <ArrowRight />
        </Button>
      </div>
    </form>
  );
}
