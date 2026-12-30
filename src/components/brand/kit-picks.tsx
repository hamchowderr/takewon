"use client";

import { api } from "@convex/_generated/api";
import type { BrandKit } from "@convex/lib/brandKits";
import { useQuery } from "convex/react";
import Link from "next/link";

import { PickList } from "@/components/ui/pick-list";

import { type TeamCaptions } from "@/components/automations/caption-style-picker";

import { KitCaptionLook } from "./kit-caption-look";
import { KitField, KitSection } from "./kit-layout";

type Pick = "captions" | "titles";

const KIT_KIND: Record<Pick, string> = { captions: "caption", titles: "titles" };

const ROWS: { pick: Pick; label: string; description: string }[] = [
  {
    pick: "titles",
    label: "Titles kit",
    description: "How name lower thirds, titles and chapter cards look.",
  },
];

/**
 * The kit's picks from the library: its caption look and a titles kit. A client's kit or
 * yours left on the team's choice uses the team's.
 */
export function KitPicks({
  organizationId,
  kit,
  team,
  captions,
  onChange,
  disabled,
}: {
  organizationId: string;
  kit: BrandKit;
  team: BrandKit | null;
  captions: TeamCaptions;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
}) {
  const library = useQuery(api.style.styleLibrary.list, { organizationId });
  const entries = library?.entries ?? [];
  const nameOf = (id: string | undefined) =>
    id ? (entries.find((entry) => entry.id === id)?.name ?? "A kit no longer in your library") : "";

  function set(pick: Pick, value: string) {
    const kits = { ...kit.kits, [pick]: value };
    if (!value) delete kits[pick];
    onChange({ ...kit, kits });
  }

  return (
    <KitSection
      title="Captions And Titles"
      description={
        <>
          Kits from the{" "}
          <Link href="/effects" className="underline underline-offset-2">
            Effects
          </Link>{" "}
          library. Videos made with this kit use them.
        </>
      }
    >
      <KitCaptionLook
        kit={kit}
        team={team}
        captions={captions}
        entries={entries}
        onChange={(next) => set("captions", next)}
        disabled={disabled}
      />
      {ROWS.map(({ pick, label, description }) => {
        const value = kit.kits?.[pick] ?? "";
        const inherited = team?.kits?.[pick];
        const options = entries
          .filter((entry) => entry.kind === "kit" && entry.kitKind === KIT_KIND[pick])
          .map((entry) => ({ value: entry.id, label: entry.name }));
        // A pick that has since left the library still shows, so it can be changed.
        if (value && !options.some((option) => option.value === value)) {
          options.unshift({ value, label: nameOf(value) });
        }
        const none = team
          ? inherited
            ? `From your team's kit: ${nameOf(inherited)}`
            : "Your team's titles"
          : "Titles from Settings";
        const id = `kit-kits-${pick}`;
        return (
          <KitField key={pick} label={label} htmlFor={id} description={description}>
            <PickList
              id={id}
              aria-label={label}
              value={value}
              onChange={(next) => set(pick, next)}
              options={[{ value: "", label: none }, ...options]}
              className="w-full"
              disabled={disabled}
            />
          </KitField>
        );
      })}
    </KitSection>
  );
}
