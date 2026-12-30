"use client";

import type { AutomationNode, Brand } from "@takewon/automation-core";
import {
  BRAND_WORDS,
  KIND_WORDS,
  nodeTypeOf,
  wantedKind,
  writeSource,
} from "@takewon/automation-core";
import { getStep, userInputSchema } from "@takewon/step-catalog";

import Link from "next/link";

import { FilePicture } from "@/components/steps/step-fields";

import { nodeTitle } from "@/lib/automations";
import { fieldLabel } from "@/lib/catalog";

type NodeContent = Omit<AutomationNode, "position">;

export function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** A thing a step takes care of by itself, shown as one line. */
type Handled = {
  label: string;
  text: string;
  settings?: boolean;
  href?: string;
  picture?: string;
};

/** A setting the team's brand fills in, and whether the brand has it yet. */
type BrandField = {
  word: string;
  set: boolean;
  usual?: string;
  choices?: { value: string; label: string }[];
};

/** Settings the team's brand fills in for this step. */
export function brandFieldsOf(
  node: NodeContent,
  brand: Brand,
  music: { name: string; file: string }[],
): Record<string, BrandField> {
  return Object.fromEntries(
    Object.entries(nodeTypeOf(node)?.brand ?? {}).map(([name, key]) => [
      name,
      {
        word: BRAND_WORDS[key],
        set: Boolean(brand[key]),
        ...(key === "music" && music.length > 0
          ? {
              usual: "First track in your library",
              choices: music.map((track) => ({ value: track.file, label: track.name })),
            }
          : {}),
      },
    ]),
  );
}

/**
 * Where a file setting can come from, in plain words. What is saved is a reference the
 * runner fills in; nobody sees or types it.
 */
export function fileSources(
  before: NodeContent[],
  startGivesFile: boolean,
): { value: string; label: string }[] {
  return [
    ...(startGivesFile
      ? [{ value: writeSource({ from: "trigger" })!, label: "The file that started the run" }]
      : []),
    // A step that makes text or data, such as a transcript, has no file to offer.
    ...before
      .filter((other) => nodeTypeOf(other)?.gives !== "data")
      .map((other) => ({
        value: writeSource({ from: "step", id: other.id })!,
        label: `The file from ${nodeTitle(other)}`,
      })),
  ];
}

/** Steps that read the nearest video's words. */
const READS_VIDEO = new Set<NodeContent["kind"]>([
  "moments",
  "carousel",
  "chapters",
  "broll",
  "broll-plan",
  "motion-plan",
  "motion",
  "sound-effects",
  "cleanup",
  "subtitles",
]);

/** What a step of its kind takes care of by itself, whatever its settings. */
function byKind(node: NodeContent): Handled[] {
  const lines: Handled[] = [];
  if (READS_VIDEO.has(node.kind)) {
    lines.push({
      label: "Video",
      text: "the nearest video before this step, transcribed with each word's timing",
    });
  }
  if (node.kind === "cleanup") lines.push({ label: "Pauses", text: "where the video goes silent" });
  if (node.kind === "footage-check") {
    lines.push({
      label: "Videos",
      text: "every video before this step and, from a creator's folder, each hook and ending take",
    });
  }
  return lines;
}

/** The file setting the step before fills in, when it is left empty. */
function automaticLine(node: NodeContent, automaticField: string | null): Handled[] {
  if (!automaticField || !isBlank(node.input[automaticField])) return [];
  const step = node.kind === "step" ? getStep(node.stepId ?? "") : undefined;
  const word = KIND_WORDS[wantedKind(automaticField)];
  // A list takes every file that reaches it, such as the clips of Cut To The Beat.
  const many = step?.listInput?.field === automaticField;
  const label = fieldLabel(automaticField).replace(/ URLs?$/i, "");
  return [
    {
      label: many && !label.endsWith("s") ? `${label}s` : label,
      text: many ? `every ${word} that reaches this step` : `the nearest ${word} before this step`,
    },
  ];
}

/** Length Cuts and Hook And Ending Variants keeping a paid creator's ad disclosure. */
function disclosureLine(node: NodeContent): Handled[] {
  const step = node.kind === "step" ? getStep(node.stepId ?? "") : undefined;
  if (!step?.readsWords) return [];
  const parsed = userInputSchema(step).safeParse(node.input);
  const settings = (parsed.success ? parsed.data : node.input) as Record<string, unknown>;
  if (step.readsWords(settings).length === 0) return [];
  return [
    { label: "Paid-ad disclosure", text: "found in what the creator says, and kept in every cut" },
  ];
}

/** What the team's brand fills in, and the brand settings a required one still needs. */
function brandLines(
  node: NodeContent,
  brandFields: Record<string, BrandField>,
  brand: Brand,
  music: { name: string; file: string }[],
  required: (name: string) => boolean,
): { lines: Handled[]; unset: string[] } {
  const lines: Handled[] = [];
  const unset: string[] = [];
  for (const [name, { word, set }] of Object.entries(brandFields)) {
    if (!isBlank(node.input[name])) continue;
    const key = nodeTypeOf(node)?.brand?.[name];
    if (!set) {
      if (required(name)) unset.push(word);
      continue;
    }
    lines.push({
      label: fieldLabel(name).replace(/ URLs?$/, ""),
      text:
        key === "music" && music[0]
          ? `${music[0].name}, the first track in your library`
          : `your team's ${word}`,
      settings: true,
      ...(key === "logo" ? { picture: brand.logo } : {}),
    });
  }
  return { lines, unset };
}

/**
 * A line for each setting an earlier step or the trigger fills in. Numbered settings
 * filled the same way, such as Hook take 1 to 5 from a creator's folder, share one line.
 */
function filledLines(node: NodeContent, filled: Record<string, string>): Handled[] {
  const lines = new Map<string, Handled>();
  for (const [name, note] of Object.entries(filled)) {
    if (!isBlank(node.input[name])) continue;
    const text = note.replace(/^Automatic\. Uses /, "").replace(/\. Fill it in.*$/, "");
    const same = lines.get(text);
    if (same) same.label = same.label.replace(/ \d+( URLs?)?$/, "s");
    else lines.set(text, { label: fieldLabel(name), text });
  }
  return [...lines.values()];
}

/** Everything a step takes care of by itself, and the brand settings it still needs. */
export function handledFor({
  node,
  automaticField,
  filled,
  captions,
  brandFields,
  brand,
  music,
  required,
}: {
  node: NodeContent;
  automaticField: string | null;
  filled: Record<string, string>;
  captions: { setup: { fixes: unknown[] } } | false | undefined;
  brandFields: Record<string, BrandField>;
  brand: Brand;
  music: { name: string; file: string }[];
  required: (name: string) => boolean;
}): { handled: Handled[]; unset: string[] } {
  const fixes = captions ? captions.setup.fixes.length : 0;
  const fromBrand = brandLines(node, brandFields, brand, music, required);
  const handled: Handled[] = [
    ...(fixes > 0
      ? [
          {
            label: "Word fixes",
            text: `${fixes} ${fixes === 1 ? "word" : "words"} your team fixes in every caption`,
            settings: true,
            href: "/settings/captions",
          },
        ]
      : []),
    ...automaticLine(node, automaticField),
    ...filledLines(node, filled),
    ...byKind(node),
    ...disclosureLine(node),
    ...Object.keys(nodeTypeOf(node)?.fromStart ?? {})
      .filter((name) => isBlank(node.input[name]))
      .map((name) => ({
        label: fieldLabel(name),
        text: "the name of the file that started the run",
      })),
    ...fromBrand.lines,
  ];
  return { handled, unset: fromBrand.unset };
}

/** The short block listing what the step takes care of by itself. */
export function HandledList({ handled }: { handled: Handled[] }) {
  if (handled.length === 0) return null;
  return (
    <div className="bg-background rounded-lg p-3">
      <p className="mb-1.5 text-xs font-medium">Handled for you</p>
      <ul className="text-muted-foreground flex flex-col gap-1 text-xs">
        {handled.map((item) => (
          <li key={item.label} className={item.picture ? "flex items-center gap-2" : undefined}>
            {item.picture && (
              <FilePicture value={item.picture} label="Your logo" className="size-8" />
            )}
            <span>
              <span className="text-foreground">{item.label}:</span> {item.text}
              {item.settings && (
                <>
                  {" "}
                  (
                  <Link href={item.href ?? "/brand"} className="underline underline-offset-2">
                    Settings
                  </Link>
                  )
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
