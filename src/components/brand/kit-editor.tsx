"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { BrandKit, KitPath } from "@convex/lib/brandKits";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Plus, X } from "lucide-react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";

import { SettingRow, SettingsSection } from "@/components/settings/settings-shell";
import { FileChoice } from "@/components/steps/step-fields";
import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { KitPicks } from "./kit-picks";
import { KitPreview } from "./kit-preview";
import { MusicLibrary } from "./music-library";

type Loaded = NonNullable<ReturnType<typeof useQuery<typeof api.brandKits.get>>>;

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

function ColorField({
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
    <SettingRow label={label} htmlFor={id} description={description}>
      <div className="flex flex-col items-end gap-1">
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
            className="w-36"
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
    </SettingRow>
  );
}

function FontField({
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
    <SettingRow label={label} htmlFor={id} description={description}>
      <div className="flex flex-col items-end gap-1">
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(setAt(kit, path, event.target.value))}
          placeholder={inherited || "The Bold Font"}
          autoComplete="off"
          disabled={disabled}
          className="w-72"
        />
        <FromTeam show={!value && Boolean(inherited)}>{inherited}</FromTeam>
      </div>
    </SettingRow>
  );
}

function FileField({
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
    <SettingRow label={label} description={description} data-tour-step-id={tourId}>
      <div className="flex w-72 flex-col gap-1">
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
    </SettingRow>
  );
}

/** Up to four more colours beside the named ones, for charts, highlights and slides. */
function ExtraColors({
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
    <SettingRow
      label="More colours"
      description="Up to four more, for highlights, charts and slides."
    >
      <div className="flex flex-col items-end gap-2">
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
    </SettingRow>
  );
}

type OnCamera = NonNullable<Loaded["onCamera"]>;

/**
 * Who you are on camera, in your own kit: what your name lower third says, and the photo
 * used for you. Left empty, your account name and the title on your profile are used.
 */
function YouOnCamera({
  kit,
  onCamera,
  onChange,
}: {
  kit: BrandKit;
  onCamera: OnCamera;
  onChange: (kit: BrandKit) => void;
}) {
  const person = kit.person ?? {};
  const set = (key: "name" | "title" | "headshot", value: string) =>
    onChange({ ...kit, person: { ...person, [key]: value } });
  return (
    <SettingsSection
      title="You On Camera"
      description="Your name lower third in videos made with Brand: Me. Left empty, your account name and profile title are used."
    >
      <SettingRow label="Name" htmlFor="kit-person-name" description="As it shows under you.">
        <Input
          id="kit-person-name"
          value={person.name ?? ""}
          onChange={(event) => set("name", event.target.value)}
          placeholder={onCamera.name || "Your name"}
          maxLength={60}
          autoComplete="off"
          className="w-72"
        />
      </SettingRow>
      <SettingRow
        label="Title"
        htmlFor="kit-person-title"
        description="The line under your name, such as Host or Founder."
      >
        <Input
          id="kit-person-title"
          value={person.title ?? ""}
          onChange={(event) => set("title", event.target.value)}
          placeholder={onCamera.title || "Host"}
          maxLength={60}
          autoComplete="off"
          className="w-72"
        />
      </SettingRow>
      <SettingRow
        label="Headshot"
        description="A photo of you, for cards that show who is talking."
      >
        <div className="flex w-72 flex-col gap-1">
          <FileChoice
            id="kit-person-headshot"
            label="Headshot"
            value={person.headshot ?? ""}
            onChange={(next) => set("headshot", next)}
            upload="image"
            preview
          />
        </div>
      </SettingRow>
    </SettingsSection>
  );
}

/** Drops what was typed empty, so a client's empty setting comes from the team again. */
function cleaned(kit: BrandKit): BrandKit {
  const out: Record<string, unknown> = {};
  for (const [group, value] of Object.entries(kit)) {
    if (typeof value === "string") {
      if (value.trim()) out[group] = value.trim();
    } else if (Array.isArray(value)) {
      if (value.length > 0) out[group] = value;
    } else if (value && typeof value === "object") {
      const inner: Record<string, unknown> = {};
      for (const [key, each] of Object.entries(value as Record<string, unknown>)) {
        if (typeof each === "string") {
          if (each.trim()) inner[key] = each.trim();
        } else if (Array.isArray(each)) {
          const kept = each.filter(
            (item) => typeof item !== "string" || (item.trim() !== "" && item.trim() !== "#"),
          );
          if (kept.length > 0) inner[key] = kept;
        }
      }
      if (Object.keys(inner).length > 0) out[group] = inner;
    }
  }
  return out as BrandKit;
}

function Editor({ loaded, organizationId }: { loaded: Loaded; organizationId: string }) {
  const save = useMutation(api.brandKits.save);
  const [typed, setTyped] = useState<BrandKit | null>(null);
  const [pending, setPending] = useState(false);
  const kit = typed ?? loaded.own;
  const team = loaded.team;
  const disabled = !loaded.canEdit;
  const isClient = loaded.clientId !== null;
  // A client's kit and yours fill in on top of the team's.
  const layered = isClient || loaded.mine;
  const field = { kit, team, onChange: setTyped, disabled };
  // The preview shows what videos get: what is typed here, on top of the team's kit.
  const shown = layered ? stack(team ?? {}, cleaned(kit)) : cleaned(kit);
  const onCamera = loaded.onCamera;
  const lowerThird = onCamera
    ? {
        name: kit.person?.name?.trim() || onCamera.name,
        title: kit.person?.title?.trim() || onCamera.title,
      }
    : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!typed) return;
    setPending(true);
    try {
      await save({
        organizationId,
        ...(loaded.clientId ? { clientId: loaded.clientId } : {}),
        ...(loaded.mine ? { mine: true } : {}),
        kit: cleaned(typed),
      });
      setTyped(null);
      toast.success("Saved");
    } catch (caught) {
      toast.error(errorMessage(caught, "The brand kit could not be saved. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-10">
      {!layered && <StartPageTour tourId="brand" />}
      <div className="flex flex-col gap-8 lg:flex-row-reverse lg:items-start lg:gap-12">
        <div className="lg:sticky lg:top-6" data-tour-step-id="tour-brand-welcome">
          <KitPreview
            kit={shown}
            name={loaded.mine ? (lowerThird?.name ?? "You") : loaded.name}
            {...(loaded.mine ? { label: "Preview of my brand kit" } : {})}
            lowerThird={lowerThird}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-10">
          {onCamera && <YouOnCamera kit={kit} onCamera={onCamera} onChange={setTyped} />}
          <SettingsSection
            title="Logos"
            description="A PNG with a clear background works best. Each version is used where it fits."
          >
            <FileField
              path="logos.full"
              label="Logo"
              description="Your full logo, used on videos and pictures."
              kind="image"
              tourId="tour-brand-look"
              {...field}
            />
            <FileField
              path="logos.mark"
              label="Icon"
              description="Just the symbol, for small corners and profile pictures."
              kind="image"
              {...field}
            />
            <FileField
              path="logos.light"
              label="Light logo"
              description="For dark backgrounds."
              kind="image"
              {...field}
            />
            <FileField
              path="logos.dark"
              label="Dark logo"
              description="For light backgrounds."
              kind="image"
              {...field}
            />
            <FileField
              path="logos.watermark"
              label="Watermark"
              description="A faint mark that can sit on a whole video."
              kind="image"
              {...field}
            />
          </SettingsSection>

          <SettingsSection title="Colours" description="Text, cards and motion graphics use these.">
            <ColorField
              path="colors.primary"
              label="Main colour"
              description="Your brand's own colour, used for text on videos."
              {...field}
            />
            <ColorField
              path="colors.accent"
              label="Accent colour"
              description="For highlights, such as the word being spoken."
              {...field}
            />
            <ColorField
              path="colors.background"
              label="Background colour"
              description="Behind cards, slides and end screens."
              {...field}
            />
            <ColorField
              path="colors.text"
              label="Text colour"
              description="For words on the background colour."
              {...field}
            />
            <ExtraColors {...field} />
          </SettingsSection>

          <SettingsSection
            title="Fonts"
            description="Fonts installed on your toolkit. Left empty, text uses The Bold Font."
          >
            <FontField
              path="fonts.heading"
              label="Heading font"
              description="Titles, hooks and text written on videos."
              {...field}
            />
            <FontField
              path="fonts.body"
              label="Body font"
              description="Longer text, such as slides and quote cards."
              {...field}
            />
            <FontField
              path="fonts.captions"
              label="Caption font"
              description="Captions, when a caption style doesn't name its own."
              {...field}
            />
          </SettingsSection>

          <KitPicks organizationId={organizationId} {...field} />

          <SettingsSection
            title="Opening And Closing"
            description="What goes before and after your videos, and what end cards are written on."
          >
            <FileField
              path="intro"
              label="Intro"
              description="A short video played before your videos."
              kind="video"
              tourId="tour-brand-intro"
              {...field}
            />
            <FileField
              path="outro"
              label="Outro"
              description="A short video played after your videos."
              kind="video"
              {...field}
            />
            <FileField
              path="card"
              label="Card template"
              description="The picture quote cards and end cards are written on, the shape you post."
              kind="image"
              {...field}
            />
          </SettingsSection>

          <SettingsSection
            title="Music"
            description={
              loaded.mine
                ? "Tracks set here replace your team's library for your own videos."
                : isClient
                  ? "Tracks set here replace your team's library for this client."
                  : "A step that adds music lets you pick a track by name, and uses the first one until you do."
            }
            data-tour-step-id="tour-brand-music"
          >
            <div className="flex flex-col gap-2">
              <MusicLibrary
                music={kit.music ?? []}
                onChange={(music) => setTyped({ ...kit, music })}
                canEdit={!disabled}
              />
              {layered && !kit.music?.length && (team?.music?.length ?? 0) > 0 && (
                <span className="text-muted-foreground text-xs" data-from-team>
                  From your team&apos;s kit: {team!.music!.map((track) => track.name).join(", ")}
                </span>
              )}
            </div>
          </SettingsSection>
        </div>
      </div>

      <div className="bg-background/90 sticky bottom-0 flex items-center gap-3 py-3 backdrop-blur">
        {loaded.canEdit ? (
          <>
            <Button type="submit" disabled={pending || !typed}>
              {pending ? "Saving" : "Save brand kit"}
            </Button>
            {typed && (
              <Button type="button" variant="ghost" onClick={() => setTyped(null)}>
                Undo changes
              </Button>
            )}
          </>
        ) : (
          <p className="text-muted-foreground text-sm">
            Only a team owner or admin can change your team&apos;s kit.
          </p>
        )}
      </div>
    </form>
  );
}

/**
 * A client's kit or yours on top of the team's, as videos get it (the same rule the
 * backend uses).
 */
function stack(team: BrandKit, own: BrandKit): BrandKit {
  const out: Record<string, unknown> = { ...team };
  for (const [group, value] of Object.entries(own)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      out[group] = { ...((team as Record<string, object>)[group] ?? {}), ...value };
    } else {
      out[group] = value;
    }
  }
  return out as BrandKit;
}

/** One kit on the Brand page: the team's, or a client's or yours on top of it. */
export function KitEditor({ clientId, mine }: { clientId?: Id<"clients">; mine?: boolean }) {
  const team = useActiveTeam();
  const loaded = useQuery(api.brandKits.get, {
    organizationId: team.id,
    ...(clientId ? { clientId } : {}),
    ...(mine ? { mine: true } : {}),
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="icon" className="-ml-2">
          <Link href="/brand" transitionTypes={["nav-back"]}>
            <ArrowLeft />
            <span className="sr-only">Back to brand kits</span>
          </Link>
        </Button>
        <div className="flex flex-col gap-0.5">
          <h1 className="text-2xl font-semibold tracking-tight">
            {loaded ? `${loaded.name} Brand Kit` : "Brand Kit"}
          </h1>
          <p className="text-muted-foreground max-w-prose text-sm">
            {clientId
              ? "Only what's different for this client. Anything left empty comes from your team's kit."
              : mine
                ? "Only what's different when you make content as yourself, with Brand: Me. Anything left empty comes from your team's kit, and only you can see or change it."
                : "Set once. Every automation uses it by itself, and each client's kit fills in on top of it."}
          </p>
        </div>
        {clientId && loaded && (
          <Button asChild variant="ghost" size="sm" className="ml-auto">
            <Link href={`/clients/${clientId}`}>Open client</Link>
          </Button>
        )}
        {!clientId && !mine && loaded?.canEdit && (
          <Button asChild variant="secondary" size="sm" className="ml-auto">
            <Link href="/brand/style-setup">Set up my style</Link>
          </Button>
        )}
      </div>
      {loaded === undefined ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
        </div>
      ) : loaded === null ? (
        <p className="text-muted-foreground rounded-xl bg-surface px-4 py-3 text-sm">
          This client is gone.{" "}
          <Link href="/brand" className="underline underline-offset-4">
            Back to brand kits
          </Link>
        </p>
      ) : (
        <Editor
          key={loaded.clientId ?? (loaded.mine ? "mine" : "team")}
          loaded={loaded}
          organizationId={team.id}
        />
      )}
    </>
  );
}
