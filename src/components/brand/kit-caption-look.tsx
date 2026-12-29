"use client";

import type { BrandKit } from "@convex/lib/brandKits";
import type { CaptionLook, CaptionShape } from "@takewon/automation-core";
import type { StyleEntry } from "@takewon/style-library";
import Link from "next/link";

import { shapeLooks, type TeamCaptions } from "@/components/automations/caption-style-picker";
import { CaptionPreview } from "@/components/settings/caption-preview";
import { PickList } from "@/components/ui/pick-list";

import { KitField } from "./kit-layout";

type Shown = { shape: CaptionShape; label: string; name: string; look: CaptionLook | null };

/** The style a caption kit gives each shape, read from the library. */
function kitLooks(kit: StyleEntry, entries: StyleEntry[]): Shown[] {
  const items = Array.isArray(kit.body.items)
    ? (kit.body.items as { ref: string; role: CaptionShape }[])
    : [];
  return items.flatMap((item) => {
    const entry = entries.find((one) => one.id === item.ref);
    if (!entry) return [];
    const label = { vertical: "Vertical", wide: "Wide", square: "Square" }[item.role];
    const name = String(entry.body.name ?? entry.name);
    return [{ shape: item.role, label, name, look: (entry.body.look as CaptionLook) ?? null }];
  });
}

const sameNames = (a: Shown[], b: Shown[]) =>
  a.length === b.length &&
  a.every((one) => b.some((other) => other.shape === one.shape && other.name === one.name));

/** One option of the picker: a still of the kit's vertical look and its name. */
function KitOption({ name, look }: { name: string; look: CaptionLook | null }) {
  return (
    <span className="flex items-center gap-2">
      {look && <CaptionPreview look={look} zoom={0.22} />}
      {name}
    </span>
  );
}

/**
 * The caption look in a brand kit. On the team's kit it is the team's caption look, the
 * same one Style Setup and Settings > Captions save: picking a kit sets the style for every
 * shape. A client's kit or yours can pick its own, or keep the team's.
 */
export function KitCaptionLook({
  kit,
  team,
  captions,
  entries,
  onChange,
  disabled,
}: {
  kit: BrandKit;
  team: BrandKit | null;
  captions: TeamCaptions;
  entries: StyleEntry[];
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const kits = entries.filter((entry) => entry.kind === "kit" && entry.kitKind === "caption");
  const teamLooks = shapeLooks(captions) as Shown[];
  const pickedId = kit.kits?.captions;
  // On the team's kit the look is kept in one place, so the kit it matches shows as picked.
  const matched = team
    ? undefined
    : kits.find((entry) => sameNames(kitLooks(entry, entries), teamLooks))?.id;
  const value = pickedId ?? matched ?? "";
  const picked = kits.find((entry) => entry.id === value);
  const shown = picked ? kitLooks(picked, entries) : teamLooks;
  const id = "kit-kits-captions";
  const options = kits.map((entry) => ({
    value: entry.id,
    label: <KitOption name={entry.name} look={kitLooks(entry, entries)[0]?.look ?? null} />,
  }));
  if (value && !picked) options.unshift({ value, label: <>A kit no longer in your library</> });

  return (
    <KitField
      label="Caption kit"
      htmlFor={id}
      description={
        team
          ? "Captions on this kit's videos. Keep your team's look, or pick one of its own."
          : "Your team's caption look for tall, wide and square videos. Style Setup and Settings change the same look."
      }
    >
      <PickList
        id={id}
        aria-label="Caption kit"
        value={value}
        onChange={onChange}
        options={[
          { value: "", label: team ? "Your team's caption look" : "Your own mix of styles" },
          ...options,
        ]}
        className="h-auto w-full"
        disabled={disabled}
      />
      <ul aria-label="Captions on each shape" className="flex flex-wrap gap-3">
        {shown.map(({ shape, label, name, look }) => (
          <li key={shape} className="flex flex-col items-start gap-1 text-xs">
            {look && <CaptionPreview look={look} shape={shape} zoom={0.5} />}
            <span className="text-muted-foreground">
              {label}: <span className="text-foreground">{name}</span>
            </span>
          </li>
        ))}
      </ul>
      {!team && (
        <p className="text-muted-foreground text-xs">
          Pick a different style for one shape, or make your own, in{" "}
          <Link href="/settings/captions" className="underline underline-offset-2">
            Settings &gt; Captions
          </Link>
          .
        </p>
      )}
    </KitField>
  );
}
