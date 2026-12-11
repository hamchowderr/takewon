"use client";

import {
  type AgentTool,
  type AutomationNode,
  agentToolsOf,
  agentToolsProblem,
  agentToolTypes,
  allNodeTypes,
  DEFAULT_TOOL_USES,
  getNodeType,
  GROUP_LABELS,
  MAX_AGENT_TOOLS,
  MAX_TOOL_USES,
  personOnly,
  toolNameFor,
  toolSettings,
} from "@takewon/automation-core";
import { getStep } from "@takewon/step-catalog";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";

import { StepFields } from "@/components/steps/setting-fields";
import { fromInput, toInput } from "@/components/steps/step-fields";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { fieldLabel } from "@/lib/catalog";

import { NumberBox } from "./moments-settings";

type NodeContent = Omit<AutomationNode, "position">;
type Who = "fixed" | "agent";

const WHO: { value: Who; label: string }[] = [
  { value: "fixed", label: "Fixed" },
  { value: "agent", label: "Agent Decides" },
];

/** The steps a tool can run, grouped as in the step list. */
function toolChoices() {
  const groups = new Map<string, { type: string; title: string }[]>();
  for (const type of agentToolTypes(allNodeTypes())) {
    const label = GROUP_LABELS[type.group];
    groups.set(label, [...(groups.get(label) ?? []), { type: type.type, title: type.title }]);
  }
  return [...groups.entries()];
}

/** A new tool for a step: named after it, with a plain first line on when to use it. */
function newTool(type: string, taken: string[]): AgentTool {
  const nodeType = getNodeType(type);
  const base = toolNameFor(nodeType?.title ?? "tool");
  let name = base;
  for (let count = 2; taken.includes(name); count += 1) name = `${base}_${count}`.slice(0, 40);
  return {
    type,
    name,
    whenToUse: nodeType ? `Use it to ${nodeType.title.toLowerCase()}.` : "",
    fixed: {},
    decides: [],
    maxUses: DEFAULT_TOOL_USES,
    askFirst: false,
  };
}

/**
 * The Agent step's tools: the team's steps the agent may run while it works. Each says when
 * to use it, which settings are fixed and which the agent decides, and how often it may run.
 */
export function AgentTools({
  node,
  onChange,
  openTool,
}: {
  node: NodeContent;
  onChange: (input: Record<string, unknown>) => void;
  /** A tool clicked on the canvas, to open here. `at` changes with each click. */
  openTool?: { tool?: number; at: number };
}) {
  const tools = agentToolsOf(node.input.tools);
  const [open, setOpen] = useState<number | null>(openTool?.tool ?? null);
  // A new click on a tool's circle opens that tool, even after it was closed here.
  const [seenOpenTool, setSeenOpenTool] = useState(openTool);
  if (seenOpenTool !== openTool) {
    setSeenOpenTool(openTool);
    if (openTool?.tool !== undefined) setOpen(openTool.tool);
  }
  const [picking, setPicking] = useState(false);
  const problem = agentToolsProblem(tools);
  const save = (next: AgentTool[]) => {
    const input = { ...node.input };
    if (next.length) input.tools = next;
    else delete input.tools;
    onChange(input);
  };
  const id = (name: string) => `node-${node.id}-${name}`;

  return (
    <Field>
      <FieldLabel id={id("tools-label")}>Tools</FieldLabel>
      <FieldDescription>
        Steps the agent may run while it works. It uses one only when the job needs it.
      </FieldDescription>
      {tools.length > 0 && (
        <ul aria-labelledby={id("tools-label")} className="flex flex-col gap-2">
          {tools.map((tool, index) => (
            <li key={`${tool.type}-${index}`} className="bg-background rounded-lg">
              <button
                id={id(`tool-${index}-item`)}
                type="button"
                aria-expanded={open === index}
                className="focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg p-3 text-left outline-none focus-visible:ring-3"
                onClick={() => setOpen(open === index ? null : index)}
              >
                <ChevronRight
                  aria-hidden="true"
                  className={`text-muted-foreground size-4 shrink-0 transition-transform ${open === index ? "rotate-90" : ""}`}
                />
                <span className="grid min-w-0">
                  <span className="truncate text-sm font-medium">
                    {getNodeType(tool.type)?.title ?? tool.name}
                  </span>
                  <span className="text-muted-foreground truncate text-xs">{summary(tool)}</span>
                </span>
              </button>
              {open === index && (
                <ToolEditor
                  idPrefix={id(`tool-${index}`)}
                  tool={tool}
                  onChange={(changed) =>
                    save(tools.map((one, at) => (at === index ? changed : one)))
                  }
                  onRemove={() => {
                    setOpen(null);
                    save(tools.filter((_, at) => at !== index));
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {problem && <FieldError>{problem}</FieldError>}
      {tools.length < MAX_AGENT_TOOLS && (
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger asChild>
            <Button
              id={id("add-tool")}
              type="button"
              variant="secondary"
              size="sm"
              className="self-start"
            >
              <Plus />
              Add Tool
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <Command>
              <CommandInput placeholder="Find a step" aria-label="Find a step" />
              <CommandList>
                <CommandEmpty>No step by that name.</CommandEmpty>
                {toolChoices().map(([group, choices]) => (
                  <CommandGroup key={group} heading={group}>
                    {choices.map((choice) => (
                      <CommandItem
                        key={choice.type}
                        value={`${choice.title} ${choice.type}`}
                        onSelect={() => {
                          const added = newTool(
                            choice.type,
                            tools.map((one) => one.name),
                          );
                          save([...tools, added]);
                          setOpen(tools.length);
                          setPicking(false);
                        }}
                      >
                        {choice.title}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </Field>
  );
}

/** One line under a tool's name: how often, and what the agent decides. */
function summary(tool: AgentTool): string {
  const uses = `Up to ${tool.maxUses} time${tool.maxUses === 1 ? "" : "s"} a run`;
  if (!tool.decides.length) return `${uses}. Every setting fixed.`;
  return `${uses}. The agent decides ${tool.decides.map(fieldLabel).join(", ")}.`;
}

function ToolEditor({
  idPrefix,
  tool,
  onChange,
  onRemove,
}: {
  idPrefix: string;
  tool: AgentTool;
  onChange: (tool: AgentTool) => void;
  onRemove: () => void;
}) {
  const nodeType = getNodeType(tool.type);
  const step = getStep(tool.type.slice("step:".length));
  const settings = nodeType ? toolSettings(nodeType) : [];
  const [values, setValues] = useState(() => fromInput(tool.fixed));
  const id = (name: string) => `${idPrefix}-${name}`;
  const fileWords = step?.listInput
    ? "It works on files that reached this step. The agent names which."
    : step?.primaryInput
      ? "It works on a file that reached this step. The agent names which."
      : null;

  const setWho = (name: string, who: Who) => {
    const decides =
      who === "agent" ? [...tool.decides, name] : tool.decides.filter((one) => one !== name);
    const fixed = { ...tool.fixed };
    if (who === "agent") delete fixed[name];
    onChange({ ...tool, decides, fixed });
  };

  const setFixed = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    const field = settings.find((one) => one.name === name);
    if (!field) return;
    const parsed = toInput([{ name, schema: field.schema as never, required: false }], next);
    if (!parsed.ok) return;
    const fixed = { ...tool.fixed };
    if (name in parsed.input) fixed[name] = parsed.input[name];
    else delete fixed[name];
    onChange({ ...tool, fixed });
  };

  // What the step needs, or what is already set, shows first; the rest waits under More.
  const asked = new Set([...(nodeType?.settings.required ?? []), ...(nodeType?.ask ?? [])]);
  const shown = ({ name }: { name: string }) =>
    asked.has(name) || tool.decides.includes(name) || name in tool.fixed;
  const [main] = useState(() => settings.filter(shown));
  const more = settings.filter((setting) => !main.includes(setting));

  const row = ({ name, schema }: (typeof settings)[number]) => {
    const label = (schema as { title?: string }).title ?? fieldLabel(name);
    const onlyPerson = nodeType ? personOnly(nodeType, name) : false;
    const who: Who = tool.decides.includes(name) ? "agent" : "fixed";
    return (
      <div key={name} className="bg-muted/50 flex flex-col gap-2 rounded-lg p-3">
        <span id={id(`${name}-label`)} className="text-sm font-medium">
          {label}
        </span>
        {onlyPerson ? (
          <p className="text-muted-foreground text-sm">Only you pick this one.</p>
        ) : (
          <Segmented<Who>
            aria-labelledby={id(`${name}-label`)}
            value={who}
            onValueChange={(next) => setWho(name, next)}
            options={WHO}
          />
        )}
        {who === "fixed" ? (
          // The row already names the setting, so the field's own label is for screen readers.
          <div className="[&_[data-slot=field-label]]:sr-only">
            <StepFields
              fields={[{ name, schema: schema as never, required: false }]}
              values={values}
              idPrefix={id("fixed")}
              onChange={setFixed}
            />
          </div>
        ) : (
          <p className="text-muted-foreground text-sm text-pretty">
            The agent fills this in each time it uses the tool.
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5 px-3 pt-1 pb-4">
      <Field>
        <FieldLabel htmlFor={id("when")}>When to Use It</FieldLabel>
        <Textarea
          id={id("when")}
          value={tool.whenToUse}
          maxLength={1000}
          rows={3}
          className="bg-background"
          onChange={(event) => onChange({ ...tool, whenToUse: event.target.value })}
        />
        <FieldDescription>The agent reads this to decide.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor={id("name")}>Name the Agent Sees</FieldLabel>
        <Input
          id={id("name")}
          value={tool.name}
          maxLength={40}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          className="bg-background"
          onChange={(event) => onChange({ ...tool, name: event.target.value })}
        />
      </Field>

      <section aria-labelledby={id("settings")} className="flex flex-col gap-3">
        <h4 id={id("settings")} className="text-sm font-medium">
          Settings
        </h4>
        {fileWords && <p className="text-muted-foreground text-sm text-pretty">{fileWords}</p>}
        {settings.length === 0 && (
          <p className="text-muted-foreground text-sm">Nothing else to set.</p>
        )}
        {main.map((setting) => row(setting))}
        {more.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex w-full items-center gap-1.5 rounded-md py-1 text-sm font-medium outline-none focus-visible:underline">
              <ChevronRight
                className="size-4 transition-transform group-data-[state=open]:rotate-90"
                aria-hidden="true"
              />
              More Settings ({more.length})
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-3 pt-3">
              {more.map((setting) => row(setting))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </section>

      <Field orientation="horizontal" className="items-start">
        <Switch
          id={id("ask")}
          checked={tool.askFirst}
          onCheckedChange={(on) => onChange({ ...tool, askFirst: on })}
        />
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={id("ask")} className="font-normal">
            Ask a Person First
          </FieldLabel>
          <FieldDescription className="text-sm">
            Each use waits until someone on the team approves it. They can change what the agent
            decided, or say no and tell it why.
          </FieldDescription>
        </div>
      </Field>

      <Field>
        <FieldLabel htmlFor={id("uses")}>Most Uses in One Run</FieldLabel>
        <NumberBox
          id={id("uses")}
          value={tool.maxUses}
          min={1}
          max={MAX_TOOL_USES}
          onSave={(value) => onChange({ ...tool, maxUses: value ?? DEFAULT_TOOL_USES })}
        />
      </Field>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive self-start"
        onClick={onRemove}
      >
        Remove Tool
      </Button>
    </div>
  );
}
