"use client";

import { api } from "@convex/_generated/api";
import {
  type AutomationNode,
  EDIT_STRENGTHS,
  type EditStrength,
  editStyleSettings,
  recipeText,
  STRENGTH_LABELS,
  STRENGTH_WORDS,
} from "@takewon/automation-core";
import { BUILTIN_EDIT_STYLES, editStyleRecipe, type StyleEntry } from "@takewon/style-library";
import { useQuery } from "convex/react";
import Link from "next/link";

import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useActiveTeam } from "@/lib/team-context";

import { setOrClear } from "./moments-settings";

type NodeContent = Omit<AutomationNode, "position">;
type Settings = Record<string, unknown>;

/** No style on the step: it follows the upload's style, or else the team's default. */
const FOLLOW = "follow";
const FOLLOW_LABEL = "The upload's, or your team's default";

const STRENGTH_OPTIONS = EDIT_STRENGTHS.map((value) => ({ value, label: STRENGTH_LABELS[value] }));

/** The styles grouped the way they were filmed: Sit-down, Talking head, Any and so on. */
export function groupedStyles(entries: StyleEntry[]): { group: string; entries: StyleEntry[] }[] {
  const groups = new Map<string, StyleEntry[]>();
  for (const entry of entries) {
    const group = entry.owner.level === "builtin" ? (entry.group ?? "Other") : "Saved by your team";
    groups.set(group, [...(groups.get(group) ?? []), entry]);
  }
  return [...groups].map(([group, list]) => ({ group, entries: list }));
}

/**
 * Edit In A Style: one edit style from the Style Library and how strongly to use it. The
 * steps after this one follow it wherever they are left empty or at their usual setting.
 */
export function EditStyleMain({
  node,
  onChange,
}: {
  node: NodeContent;
  onChange: (input: Settings) => void;
}) {
  const team = useActiveTeam();
  const library = useQuery(api.style.styleLibrary.list, { organizationId: team.id });
  const styles = (library?.entries ?? BUILTIN_EDIT_STYLES).filter(
    (entry) => entry.kind === "edit_style" && entry.status === "approved",
  );
  const own = editStyleSettings(node.input);
  const teamDefault = useQuery(api.style.editStyleDefault.get, { organizationId: team.id })?.style;
  const style = own.style;
  const chosen = styles.find((entry) => entry.id === style) ?? null;
  // With no style picked, the step uses the team's default, at the team's strength unless
  // the step sets its own (as the run does, convex/lib/editStyles.ts).
  const fallback = !style && teamDefault ? styles.find((one) => one.id === teamDefault.id) : null;
  const picked = chosen ?? fallback ?? null;
  const strength =
    fallback && node.input.strength === undefined ? teamDefault!.strength : own.strength;
  const lookup = (id: string) => library?.entries.find((entry) => entry.id === id) ?? null;
  const set = (name: string, value: unknown) => onChange(setOrClear(node.input, name, value));

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`node-${node.id}-style`}>Style</FieldLabel>
        <Select
          value={chosen ? style : style ? "" : FOLLOW}
          onValueChange={(value) => set("style", value === FOLLOW ? undefined : value)}
        >
          <SelectTrigger id={`node-${node.id}-style`} className="w-full">
            <SelectValue placeholder="Pick a style">{chosen?.name ?? FOLLOW_LABEL}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={FOLLOW}>{FOLLOW_LABEL}</SelectItem>
            <SelectSeparator />
            {groupedStyles(styles).map(({ group, entries }) => (
              <SelectGroup key={group}>
                <SelectLabel>{group}</SelectLabel>
                {entries.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          {chosen ? (
            chosen.summary
          ) : style ? (
            "This style is no longer in your library. Pick another."
          ) : fallback ? (
            <>
              Uses the style picked when a file is uploaded, or else your team&apos;s default,{" "}
              {fallback.name}. Change the default on the{" "}
              <Link href="/effects?tab=edit-styles">Effects</Link> page.
            </>
          ) : (
            <>
              Uses the style picked when a file is uploaded. Your team has no default style: pick
              one here, or on the <Link href="/effects?tab=edit-styles">Effects</Link> page.
            </>
          )}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>How strongly</FieldLabel>
        <Segmented<EditStrength>
          aria-label="How strongly"
          value={strength}
          onValueChange={(value) =>
            set("strength", value === "normal" && !fallback ? undefined : value)
          }
          options={STRENGTH_OPTIONS}
        />
        <FieldDescription>{STRENGTH_WORDS[strength]}</FieldDescription>
      </Field>
      {picked && (
        <div className="bg-foreground/[0.035] rounded-lg px-3 py-2.5">
          <p className="text-muted-foreground mb-1 text-xs font-medium">
            What the steps after this one do
          </p>
          <ul className="text-sm leading-6">
            {recipeText(picked.name, editStyleRecipe(picked, lookup), strength)
              .split("\n")
              .slice(1)
              .map((line) => (
                <li key={line}>{line}</li>
              ))}
          </ul>
          <p className="text-muted-foreground mt-1.5 text-xs text-pretty">
            A setting you change on a step yourself always wins over the style.
          </p>
        </div>
      )}
    </FieldGroup>
  );
}
