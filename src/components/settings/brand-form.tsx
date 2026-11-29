"use client";

import { api } from "@convex/_generated/api";
import type { Brand } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { FileChoice } from "@/components/steps/step-fields";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { MusicLibrary, type MusicTrack } from "@/components/brand/music-library";

export type { MusicTrack };

type Typed = { brand: Brand; music: MusicTrack[] };

/** The brand items that hold one value; music is a library of tracks. */
const SINGLE_KEYS = ["logo", "color", "font", "card", "intro", "outro"] as const;
type SingleKey = (typeof SINGLE_KEYS)[number];

/**
 * The things a team sets once and every automation uses: its logo, colour and font, and
 * a library of music. Shown while setting up and again in Settings.
 */
export function BrandForm({
  brand,
  music,
  canEdit,
  submitLabel = "Save brand",
  onSaved,
  save,
  rows = false,
  essentials = false,
}: {
  brand: Brand;
  music: MusicTrack[];
  canEdit: boolean;
  submitLabel?: string;
  onSaved?: () => void;
  /** Saves somewhere other than the team's own brand, such as a client's. */
  save?: (typed: Typed) => Promise<unknown>;
  /** Settings shows each setting as a row, its control on the right. */
  rows?: boolean;
  /**
   * Only the logo and colour, the two most steps use. Setting up shows these; the rest
   * (font, card, intro, outro, music) stay as they were and are set in Settings.
   */
  essentials?: boolean;
}) {
  const team = useActiveTeam();
  const setBrand = useMutation(api.teamSettings.setBrand);
  const [typed, setTyped] = useState<Typed | null>(null);
  const [pending, setPending] = useState(false);
  const shown = typed ?? { brand, music };
  const set = (key: SingleKey, value: string) =>
    setTyped({ ...shown, brand: { ...shown.brand, [key]: value } });
  const orientation = rows ? "responsive" : "vertical";
  const hex = /^#[0-9A-Fa-f]{6}$/.test(shown.brand.color ?? "") ? shown.brand.color : "#000000";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!typed) return onSaved?.();
    setPending(true);
    try {
      const cleaned = {
        brand: Object.fromEntries(
          SINGLE_KEYS.flatMap((key) =>
            typed.brand[key]?.trim() ? [[key, typed.brand[key]!.trim()]] : [],
          ),
        ),
        music: typed.music,
      };
      await (save ? save(cleaned) : setBrand({ organizationId: team.id, ...cleaned }));
      setTyped(null);
      toast.success("Saved");
      onSaved?.();
    } catch (caught) {
      toast.error(errorMessage(caught, "Your brand could not be saved. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FieldGroup>
        <Field orientation={orientation} data-tour-step-id="tour-brand-look">
          <FieldContent>
            <FieldLabel htmlFor="brand-logo">Logo</FieldLabel>
            <FieldDescription>A PNG with a clear background works best.</FieldDescription>
          </FieldContent>
          <div className={rows ? "@md/field-group:w-72" : undefined}>
            <FileChoice
              id="brand-logo"
              label="Logo"
              value={shown.brand.logo ?? ""}
              onChange={(value) => set("logo", value)}
              disabled={!canEdit}
              upload="image"
              preview
            />
          </div>
        </Field>
        <Field orientation={orientation} data-tour-step-id="tour-brand-look">
          <FieldContent>
            <FieldLabel htmlFor="brand-color">Brand colour</FieldLabel>
            <FieldDescription>Used for text written on videos and pictures.</FieldDescription>
          </FieldContent>
          <div className={cn("flex items-center gap-2", rows && "@md/field-group:w-72")}>
            <input
              type="color"
              aria-label="Pick the brand colour"
              value={hex}
              onChange={(event) => set("color", event.target.value.toUpperCase())}
              disabled={!canEdit}
              className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed"
            />
            <Input
              id="brand-color"
              value={shown.brand.color ?? ""}
              onChange={(event) => set("color", event.target.value)}
              placeholder="#FFCC00"
              className={rows ? "flex-1" : "w-36"}
              autoComplete="off"
              disabled={!canEdit}
            />
          </div>
        </Field>
        {!essentials && (
          <>
            <Field orientation={orientation}>
              <FieldContent>
                <FieldLabel htmlFor="brand-font">Font</FieldLabel>
                <FieldDescription>
                  A font installed on your toolkit. Left empty, text uses The Bold Font.
                </FieldDescription>
              </FieldContent>
              <Input
                id="brand-font"
                value={shown.brand.font ?? ""}
                onChange={(event) => set("font", event.target.value)}
                placeholder="The Bold Font"
                autoComplete="off"
                disabled={!canEdit}
                className={rows ? "@md/field-group:w-72" : undefined}
              />
            </Field>
            <Field orientation={orientation}>
              <FieldContent>
                <FieldLabel htmlFor="brand-card">Card template</FieldLabel>
                <FieldDescription>
                  The picture quote cards and end cards are written on, such as your background with
                  your logo already on it. Make it the shape you post, for example 1080 by 1350.
                </FieldDescription>
              </FieldContent>
              <div className={rows ? "@md/field-group:w-72" : undefined}>
                <FileChoice
                  id="brand-card"
                  label="Card template"
                  value={shown.brand.card ?? ""}
                  onChange={(value) => set("card", value)}
                  disabled={!canEdit}
                  upload="image"
                  preview
                />
              </div>
            </Field>
            <Field orientation={orientation} data-tour-step-id="tour-brand-intro">
              <FieldContent>
                <FieldLabel htmlFor="brand-intro">Intro</FieldLabel>
                <FieldDescription>
                  A short video played before your videos by the intro and outro step.
                </FieldDescription>
              </FieldContent>
              <div className={rows ? "@md/field-group:w-72" : undefined}>
                <FileChoice
                  id="brand-intro"
                  label="Intro"
                  value={shown.brand.intro ?? ""}
                  onChange={(value) => set("intro", value)}
                  disabled={!canEdit}
                  upload="video"
                />
              </div>
            </Field>
            <Field orientation={orientation} data-tour-step-id="tour-brand-intro">
              <FieldContent>
                <FieldLabel htmlFor="brand-outro">Outro</FieldLabel>
                <FieldDescription>
                  A short video played after your videos by the intro and outro step.
                </FieldDescription>
              </FieldContent>
              <div className={rows ? "@md/field-group:w-72" : undefined}>
                <FileChoice
                  id="brand-outro"
                  label="Outro"
                  value={shown.brand.outro ?? ""}
                  onChange={(value) => set("outro", value)}
                  disabled={!canEdit}
                  upload="video"
                />
              </div>
            </Field>
            <Field data-tour-step-id="tour-brand-music">
              <FieldContent>
                <FieldLabel>Music library</FieldLabel>
                <FieldDescription>
                  Add as many tracks as you like. A step that adds music lets you pick one by name,
                  and uses the first one until you do.
                </FieldDescription>
              </FieldContent>
              <MusicLibrary
                music={shown.music}
                onChange={(music) => setTyped({ ...shown, music })}
                canEdit={canEdit}
              />
            </Field>
          </>
        )}
        {canEdit ? (
          <Field orientation="horizontal">
            <Button type="submit" className="w-fit" disabled={pending || (!typed && !onSaved)}>
              {pending ? "Saving" : submitLabel}
            </Button>
          </Field>
        ) : (
          <FieldDescription>Only a team owner or admin can change these.</FieldDescription>
        )}
      </FieldGroup>
    </form>
  );
}
