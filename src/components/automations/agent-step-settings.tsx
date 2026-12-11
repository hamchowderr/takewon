"use client";

import {
  AGENT_FIELD_TYPES,
  AGENT_MODELS,
  type AgentAnswer,
  type AgentField,
  type AgentFieldType,
  type AgentFiles,
  AGENT_FILES_AT_ONCE,
  type AutomationNode,
  agentAnswerReads,
  agentStepProblem,
  agentStepSettings,
  MAX_AGENT_FIELDS,
  MAX_AGENT_INSTRUCTIONS,
  MAX_AGENT_PROMPT,
  MAX_AGENT_ROUNDS,
  MIN_AGENT_ROUNDS,
  promptPreview,
} from "@takewon/automation-core";
import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { InsertData, type InsertSource, useLastRun } from "./insert-data";
import { NumberBox, setOrClear } from "./moments-settings";

type NodeContent = Omit<AutomationNode, "position">;
type Settings = Record<string, unknown>;

const ANSWERS: { value: AgentAnswer; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "yes-no", label: "Yes or No" },
  { value: "pick-files", label: "Pick Files" },
  { value: "fields", label: "Fields" },
];

const FILES: { value: AgentFiles; label: string }[] = [
  { value: "each", label: "Once per File" },
  { value: "all", label: "Once for All" },
];

const FIELD_TYPE_LABELS: Record<AgentFieldType, string> = {
  text: "Text",
  number: "Number",
  "yes-no": "Yes or No",
  list: "List",
};

const NO_FALLBACK = "none";

/** The Agent step's main settings: its job, its rules and the shape of its answer. */
export function AgentStepMain({
  node,
  onChange,
  insert,
}: {
  node: NodeContent;
  onChange: (patch: Partial<NodeContent>) => void;
  /** Where Insert Data finds what earlier steps and the last run made. */
  insert: InsertSource;
}) {
  const settings = agentStepSettings(node.input);
  const promptBox = useRef<HTMLTextAreaElement>(null);
  const [inserting, setInserting] = useState(false);
  const last = useLastRun(insert.automationId);
  // Puts a placeholder where the cursor was in the prompt, or at its end.
  const put = (read: string) => {
    const box = promptBox.current;
    if (!box) return;
    const at = box.selectionStart ?? box.value.length;
    box.setRangeText(`{{${read}}}`, at, box.selectionEnd ?? at, "end");
    box.focus();
    set("prompt", box.value);
  };
  const preview = settings.prompt.includes("{{") ? promptPreview(settings.prompt, last) : null;
  const set = (name: string, value: unknown) =>
    onChange({ input: setOrClear(node.input as Settings, name, value) });
  const setFields = (fields: AgentField[]) => set("fields", fields);
  // Said once a prompt is written, so a new step does not open on an error.
  const problem = settings.prompt.trim() ? agentStepProblem(settings) : null;
  const id = (name: string) => `node-${node.id}-${name}`;

  return (
    <>
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={id("prompt")}>Prompt</FieldLabel>
          <Button
            type="button"
            variant={inserting ? "secondary" : "ghost"}
            size="sm"
            aria-expanded={inserting}
            aria-controls={id("insert")}
            onClick={() => setInserting((open) => !open)}
          >
            Insert Data
          </Button>
        </div>
        <Textarea
          ref={promptBox}
          id={id("prompt")}
          defaultValue={settings.prompt}
          placeholder="From the clips that reach this step, pick the one that fits LinkedIn best and write its post."
          maxLength={MAX_AGENT_PROMPT}
          rows={5}
          onChange={(event) => set("prompt", event.target.value)}
        />
        {inserting && <InsertData id={id("insert")} source={insert} last={last} onPick={put} />}
        <FieldDescription>
          {preview ? (
            <>
              {last ? "In the last run it read: " : "It reads: "}
              <span className="text-foreground">{preview}</span>
            </>
          ) : (
            "The job, in plain words."
          )}
        </FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor={id("instructions")}>Rules for This Step</FieldLabel>
        <Textarea
          id={id("instructions")}
          defaultValue={settings.instructions}
          placeholder="Never pick a clip under 20 seconds. Keep the post under 150 words."
          maxLength={MAX_AGENT_INSTRUCTIONS}
          rows={3}
          onChange={(event) => set("instructions", event.target.value)}
        />
        <FieldDescription>
          Added after your team&apos;s instructions and skills from the{" "}
          <Link href="/agent" className="text-foreground underline underline-offset-4">
            Agent page
          </Link>
          .
        </FieldDescription>
      </Field>

      <Field>
        <FieldLabel id={id("files-label")}>Files</FieldLabel>
        <Segmented<AgentFiles>
          aria-labelledby={id("files-label")}
          value={settings.files}
          onValueChange={(files) => set("files", files === "each" ? undefined : files)}
          options={FILES}
        />
        <FieldDescription>
          {settings.files === "each"
            ? `When several files reach this step, each gets its own answer and goes on with it, ${AGENT_FILES_AT_ONCE} at a time. If one fails, the others carry on.`
            : "When several files reach this step, it gives one answer for all of them together."}
        </FieldDescription>
      </Field>

      <Field>
        <FieldLabel id={id("answer-label")}>Answer</FieldLabel>
        <Segmented<AgentAnswer>
          aria-labelledby={id("answer-label")}
          value={settings.answer}
          onValueChange={(answer) => {
            const next = setOrClear(node.input as Settings, "answer", answer);
            // A new Fields answer starts with one field to fill in.
            if (answer === "fields" && settings.fields.length === 0) {
              next.fields = [{ name: "", description: "", type: "text" }];
            }
            onChange({ input: next });
          }}
          options={ANSWERS}
        />
        {settings.answer === "fields" && (
          <AnswerFields nodeId={node.id} fields={settings.fields} onChange={setFields} />
        )}
        {problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <FieldDescription>
            Later steps can use its {answerWords(settings)}
            {settings.answer === "pick-files"
              ? ". Only the files it picks go on to the next step."
              : ". The files it was given go on to the next step."}
          </FieldDescription>
        )}
      </Field>

      <Field orientation="horizontal" className="items-start">
        <Switch
          id={id("memory")}
          checked={settings.memory}
          onCheckedChange={(on) => set("memory", on || undefined)}
        />
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={id("memory")} className="font-normal">
            Remember Between Runs
          </FieldLabel>
          <FieldDescription className="text-sm">
            The agent keeps notes and its past answers for this automation, so later runs can build
            on them. Only this automation uses them. Tests read them but add nothing.
          </FieldDescription>
        </div>
      </Field>
    </>
  );
}

/** The names a later step can use from the answer, in plain words. */
function answerWords(settings: ReturnType<typeof agentStepSettings>): string {
  const names = agentAnswerReads(settings)
    .map(({ read }) => read)
    .filter(Boolean);
  if (names.length === 0) return "answer";
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.length === 1 ? "answer" : "answers"}: ${list}`;
}

/** The Agent step's rarely changed settings, under More options: a fallback model and a limit. */
export function AgentStepMore({
  node,
  onChange,
}: {
  node: NodeContent;
  onChange: (input: Settings) => void;
}) {
  const settings = agentStepSettings(node.input);
  const set = (name: string, value: unknown) =>
    onChange(setOrClear(node.input as Settings, name, value));
  const id = (name: string) => `node-${node.id}-${name}`;
  return (
    <>
      <Field>
        <FieldLabel htmlFor={id("fallback")}>Fallback Model</FieldLabel>
        <Select
          value={settings.fallbackModel ?? NO_FALLBACK}
          onValueChange={(value) => set("fallbackModel", value === NO_FALLBACK ? "" : value)}
        >
          <SelectTrigger id={id("fallback")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_FALLBACK}>None</SelectItem>
            {AGENT_MODELS.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                {model.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>Tried when your team&apos;s model fails.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={id("rounds")}>Most Turns in One Run</FieldLabel>
        <NumberBox
          id={id("rounds")}
          value={node.input.maxRounds ?? settings.maxRounds}
          min={MIN_AGENT_ROUNDS}
          max={MAX_AGENT_ROUNDS}
          onSave={(value) => set("maxRounds", value)}
        />
        <FieldDescription>
          Each read, choice or answer is one turn, up to {MAX_AGENT_ROUNDS}.
        </FieldDescription>
      </Field>
    </>
  );
}

/** The named fields of a Fields answer: a name later steps read, its kind, and what goes in. */
function AnswerFields({
  nodeId,
  fields,
  onChange,
}: {
  nodeId: string;
  fields: AgentField[];
  onChange: (fields: AgentField[]) => void;
}) {
  const change = (index: number, patch: Partial<AgentField>) =>
    onChange(fields.map((one, at) => (at === index ? { ...one, ...patch } : one)));
  return (
    <div className="flex flex-col gap-5 pt-1">
      {fields.map((one, index) => (
        <div key={index} className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label
                htmlFor={`node-${nodeId}-field-${index}-name`}
                className="text-muted-foreground text-xs"
              >
                Name
              </label>
              <Input
                id={`node-${nodeId}-field-${index}-name`}
                aria-label={`Field ${index + 1} name`}
                value={one.name}
                placeholder="post"
                maxLength={40}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                className="bg-background"
                onChange={(event) => change(index, { name: event.target.value })}
              />
            </div>
            <Select
              value={one.type}
              onValueChange={(type) => change(index, { type: type as AgentFieldType })}
            >
              <SelectTrigger
                aria-label={`Field ${index + 1} kind`}
                className="bg-background w-28 shrink-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AGENT_FIELD_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {FIELD_TYPE_LABELS[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              onClick={() => onChange(fields.filter((_, at) => at !== index))}
            >
              <X />
              <span className="sr-only">
                Remove field {index + 1}
                {one.name ? ` (${one.name})` : ""}
              </span>
            </Button>
          </div>
          <label
            htmlFor={`node-${nodeId}-field-${index}-description`}
            className="text-muted-foreground -mb-1 text-xs"
          >
            What Goes in It
          </label>
          <Input
            id={`node-${nodeId}-field-${index}-description`}
            aria-label={`Field ${index + 1} description`}
            value={one.description}
            placeholder="The post, under 150 words"
            maxLength={300}
            className="bg-background"
            onChange={(event) => change(index, { description: event.target.value })}
          />
        </div>
      ))}
      {fields.length < MAX_AGENT_FIELDS && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          id={`node-${nodeId}-add-field`}
          onClick={() => onChange([...fields, { name: "", description: "", type: "text" }])}
        >
          <Plus />
          Add Field
        </Button>
      )}
    </div>
  );
}
