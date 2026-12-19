"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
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

/**
 * Setting up a team: its logo and main colour, the two things most steps use. They are
 * saved into the team's brand kit, keeping anything else it already has; the rest of the
 * kit is filled in on the Brand page.
 */
export function BrandStep({
  organizationId,
  onDone,
}: {
  organizationId: string;
  onDone: () => void;
}) {
  const loaded = useQuery(api.style.brandKits.get, { organizationId });
  const save = useMutation(api.style.brandKits.save);
  const [typed, setTyped] = useState<{ logo?: string; color?: string }>({});
  const [pending, setPending] = useState(false);
  const own = loaded?.own ?? {};
  const logo = typed.logo ?? own.logos?.full ?? "";
  const color = typed.color ?? own.colors?.primary ?? "";
  const hex = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : "#000000";
  const canEdit = loaded?.canEdit ?? false;
  const changed = typed.logo !== undefined || typed.color !== undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed) return onDone();
    setPending(true);
    try {
      const logos = { ...own.logos, full: logo.trim() || undefined };
      const colors = { ...own.colors, primary: color.trim() || undefined };
      await save({ organizationId, kit: { ...own, logos, colors } });
      toast.success("Saved");
      onDone();
    } catch (caught) {
      toast.error(errorMessage(caught, "Your brand could not be saved. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FieldGroup>
        <Field>
          <FieldContent>
            <FieldLabel htmlFor="brand-logo">Logo</FieldLabel>
            <FieldDescription>A PNG with a clear background works best.</FieldDescription>
          </FieldContent>
          <FileChoice
            id="brand-logo"
            label="Logo"
            value={logo}
            onChange={(value) => setTyped({ ...typed, logo: value })}
            disabled={!canEdit}
            upload="image"
            preview
          />
        </Field>
        <Field>
          <FieldContent>
            <FieldLabel htmlFor="brand-color">Main colour</FieldLabel>
            <FieldDescription>Used for text written on videos and pictures.</FieldDescription>
          </FieldContent>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Pick the main colour"
              value={hex}
              onChange={(event) => setTyped({ ...typed, color: event.target.value.toUpperCase() })}
              disabled={!canEdit}
              className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed"
            />
            <Input
              id="brand-color"
              value={color}
              onChange={(event) => setTyped({ ...typed, color: event.target.value })}
              placeholder="#FFCC00"
              className="w-36"
              autoComplete="off"
              disabled={!canEdit}
            />
          </div>
        </Field>
        <Field orientation="horizontal">
          <Button type="submit" className="w-fit" disabled={pending || loaded === undefined}>
            {pending ? "Saving" : "Save and continue"}
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
