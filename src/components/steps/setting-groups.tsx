"use client";

import type { ReactNode } from "react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

/**
 * Sections for a group setting with many parts, by part name. Caption styling has two dozen
 * parts; laid out in a row they read as a form to fill in. In sections, each named for what
 * it changes and closed until opened, they read like a style panel.
 */
const SECTIONS: Record<string, string> = {
  style: "Words",
  max_words_per_line: "Words",
  all_caps: "Words",
  pop: "Words",
  line_color: "Colours",
  word_color: "Colours",
  outline_color: "Colours",
  box: "Colours",
  box_color: "Colours",
  box_padding: "Colours",
  font_family: "Lettering",
  font_size: "Lettering",
  bold: "Lettering",
  italic: "Lettering",
  underline: "Lettering",
  strikeout: "Lettering",
  spacing: "Lettering",
  angle: "Lettering",
  position: "Place On Screen",
  alignment: "Place On Screen",
  x: "Place On Screen",
  y: "Place On Screen",
  outline_width: "Outline And Shadow",
  shadow_offset: "Outline And Shadow",
};

const OTHER = "Other";
const ORDER = ["Words", "Lettering", "Colours", "Place On Screen", "Outline And Shadow", OTHER];

/**
 * A group setting's parts in sections, in a set order. Null when
 * the parts do not split into two or more known sections, so they stay one plain grid.
 */
export function sectionsOf(parts: string[]): { title: string; parts: string[] }[] | null {
  const known = new Set(parts.map((part) => SECTIONS[part]).filter(Boolean));
  if (known.size < 2) return null;
  const sections = new Map<string, string[]>();
  for (const part of parts) {
    const title = SECTIONS[part] ?? OTHER;
    sections.set(title, [...(sections.get(title) ?? []), part]);
  }
  return [...sections]
    .sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map(([title, inSection]) => ({ title, parts: inSection }));
}

/** The sections, each closed until opened, with a count of what is set in it. */
export function SettingSections({
  sections,
  isSet,
  renderPart,
}: {
  sections: { title: string; parts: string[] }[];
  isSet: (part: string) => boolean;
  renderPart: (part: string) => ReactNode;
}) {
  return (
    <Accordion type="multiple" className="gap-1">
      {sections.map(({ title, parts }) => {
        const set = parts.filter(isSet).length;
        return (
          <AccordionItem key={title} value={title}>
            <AccordionTrigger className="py-1.5">
              <span>
                {title}
                {set > 0 && (
                  <span className="text-muted-foreground ml-2 font-normal">{set} set</span>
                )}
              </span>
            </AccordionTrigger>
            <AccordionContent className="grid grid-cols-2 gap-x-2 gap-y-2.5 pt-1">
              {parts.map(renderPart)}
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
