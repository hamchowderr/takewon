"use client";

import type { AutomationNode, JoinMode } from "@takewon/automation-core";
import { JOIN_MODES, joinOf } from "@takewon/automation-core";

import { Field, FieldLabel } from "@/components/ui/field";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type NodeContent = Omit<AutomationNode, "position">;

/** How a step treats the files of the lines that meet at it. */
export function JoinSetting({
  node,
  waitsFor,
  onChange,
}: {
  node: NodeContent;
  waitsFor: string[];
  onChange: (patch: Partial<NodeContent>) => void;
}) {
  const mode = joinOf(node as AutomationNode);
  const picked = JOIN_MODES.find((one) => one.value === mode) ?? JOIN_MODES[0];
  return (
    <Field>
      <FieldLabel htmlFor="join-mode">When files meet</FieldLabel>
      <Select
        value={mode}
        onValueChange={(value) =>
          onChange({ join: value === "all" ? undefined : (value as JoinMode) })
        }
      >
        <SelectTrigger id="join-mode" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {JOIN_MODES.filter(
            // Only a toolkit step has files of its own to pair.
            (one) => node.kind === "step" || (one.value !== "source" && one.value !== "position"),
          ).map((one) => (
            <SelectItem key={one.value} value={one.value}>
              {one.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-muted-foreground text-sm text-pretty">
        {mode === "all"
          ? `Waits for ${joinNames(waitsFor)} to finish, then runs once with the files from ${
              waitsFor.length === 2 ? "both" : "all of them"
            }. A side an If did not send files down is not waited for.`
          : mode === "first"
            ? `Starts as soon as one of ${joinNames(waitsFor)} finishes, with only its files. Files from the slower ones are not used.`
            : `${picked.description} The first line is ${waitsFor[0]}.`}
      </p>
    </Field>
  );
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
