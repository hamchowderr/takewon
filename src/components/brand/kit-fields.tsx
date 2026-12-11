"use client";

import type { BrandKit, KitPath } from "@convex/lib/brandKits";
import { Plus, X } from "lucide-react";
import type { ReactNode } from "react";

import { FileChoice } from "@/components/steps/step-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { KitField } from "./kit-layout";

/** What every kit field gets: the kit being typed, the team's under it, and a setter. */
export type FieldProps = {
  kit: BrandKit;
  team: BrandKit | null;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
};

const MAX_EXTRA = 4;
const HEX = /^#[0-9A-Fa-f]{6}$/;

function valueAt(kit: BrandKit, path: KitPath): string {
  const [group, key] = path.split(".") as [string, string | undefined];
  const holder = kit as Record<string, unknown>;
  if (!key) return (holder[group] as string | undefined) ?? "";
  return ((holder[group] as Record<string, string | undefined> | undefined)?.[key] ?? "") as string;
}

function setAt(kit: BrandKit, path: KitPath, value: string): BrandKit {
  const [group, key] = path.split(".") as [string, string | undefined];
  const copy = { ...kit } as Record<string, unknown>;
  if (!key) copy[group] = value;
  else copy[group] = { ...((copy[group] as object | undefined) ?? {}), [key]: value };
  return copy as BrandKit;
}

/**
 * Under an empty setting in a client's kit or yours: what its videos get from the team's
 * kit instead, so nobody wonders what an empty box means.
 */
function FromTeam({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return null;
  return (
    <span className="text-muted-foreground flex items-center gap-1.5 text-xs" data-from-team>
      From your team&apos;s kit: {children}
    </span>
  );
}

export function ColorField({
  path,
  label,
  description,
  kit,
  team,
  onChange,
  disabled,
}: {
  path: KitPath;
  label: string;
  description: string;
  kit: BrandKit;
  team: BrandKit | null;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
}) {
  const value = valueAt(kit, path);
  const inherited = team ? valueAt(team, path) : "";
  const id = `kit-${path.replace(".", "-")}`;
  return (
    <KitField label={label} htmlFor={id} description={description}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={`Pick the ${label.toLowerCase()}`}
            value={HEX.test(value) ? value : HEX.test(inherited) ? inherited : "#000000"}
            onChange={(event) => onChange(setAt(kit, path, event.target.value.toUpperCase()))}
            disabled={disabled}
            className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed"
          />
          <Input
            id={id}
            value={value}
            onChange={(event) => onChange(setAt(kit, path, event.target.value))}
            placeholder={inherited || "#FFCC00"}
            className="min-w-0 flex-1"
            autoComplete="off"
            disabled={disabled}
          />
        </div>
        <FromTeam show={!value && Boolean(inherited)}>
          <span
            aria-hidden="true"
            className="inline-block size-3 rounded-sm"
            style={{ backgroundColor: inherited }}
          />
          {inherited}
        </FromTeam>
      </div>
    </KitField>
  );
}

export function FontField({
  path,
  label,
  description,
  kit,
  team,
  onChange,
  disabled,
}: {
  path: KitPath;
  label: string;
  description: string;
  kit: BrandKit;
  team: BrandKit | null;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
}) {
  const value = valueAt(kit, path);
  const inherited = team ? valueAt(team, path) : "";
  const id = `kit-${path.replace(".", "-")}`;
  return (
    <KitField label={label} htmlFor={id} description={description}>
      <div className="flex flex-col gap-1">
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(setAt(kit, path, event.target.value))}
          placeholder={inherited || "The Bold Font"}
          autoComplete="off"
          disabled={disabled}
        />
        <FromTeam show={!value && Boolean(inherited)}>{inherited}</FromTeam>
      </div>
    </KitField>
  );
}

export function FileField({
  path,
  label,
  description,
  kind,
  kit,
  team,
  onChange,
  disabled,
  tourId,
}: {
  path: KitPath;
  label: string;
  description: string;
  kind: "image" | "video";
  kit: BrandKit;
  team: BrandKit | null;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
  tourId?: string;
}) {
  const value = valueAt(kit, path);
  const inherited = team ? valueAt(team, path) : "";
  const id = `kit-${path.replace(".", "-")}`;
  return (
    <KitField label={label} description={description} data-tour-step-id={tourId}>
      <div className="flex flex-col gap-1">
        <FileChoice
          id={id}
          label={label}
          value={value}
          onChange={(next) => onChange(setAt(kit, path, next))}
          disabled={disabled}
          upload={kind}
          preview={kind === "image"}
        />
        <FromTeam show={!value && Boolean(inherited)}>
          your team&apos;s {label.toLowerCase()}
        </FromTeam>
      </div>
    </KitField>
  );
}

/** Up to four more colours beside the named ones, for charts, highlights and slides. */
export function ExtraColors({
  kit,
  team,
  onChange,
  disabled,
}: {
  kit: BrandKit;
  team: BrandKit | null;
  onChange: (kit: BrandKit) => void;
  disabled: boolean;
}) {
  const extra = kit.colors?.extra ?? [];
  const inherited = team?.colors?.extra ?? [];
  const set = (next: string[]) => onChange({ ...kit, colors: { ...kit.colors, extra: next } });
  return (
    <KitField
      label="More colours"
      description="Up to four more, for highlights, charts and slides."
      className="sm:col-span-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {extra.map((color, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              type="color"
              aria-label={`Pick colour ${index + 1}`}
              value={HEX.test(color) ? color : "#000000"}
              onChange={(event) =>
                set(
                  extra.map((other, at) =>
                    at === index ? event.target.value.toUpperCase() : other,
                  ),
                )
              }
              disabled={disabled}
              className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed"
            />
            <Input
              aria-label={`Colour ${index + 1}`}
              value={color}
              onChange={(event) =>
                set(extra.map((other, at) => (at === index ? event.target.value : other)))
              }
              className="w-36"
              autoComplete="off"
              disabled={disabled}
            />
            {!disabled && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => set(extra.filter((_, at) => at !== index))}
              >
                <X />
                <span className="sr-only">Remove colour {index + 1}</span>
              </Button>
            )}
          </div>
        ))}
        {!disabled && extra.length < MAX_EXTRA && (
          <Button type="button" variant="outline" size="sm" onClick={() => set([...extra, "#"])}>
            <Plus />
            Add a colour
          </Button>
        )}
        <FromTeam show={extra.length === 0 && inherited.length > 0}>
          {inherited.map((color) => (
            <span
              key={color}
              aria-hidden="true"
              className="inline-block size-3 rounded-sm"
              style={{ backgroundColor: color }}
            />
          ))}
          {inherited.join(", ")}
        </FromTeam>
      </div>
    </KitField>
  );
}
