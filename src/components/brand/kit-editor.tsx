"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { BrandKit } from "@convex/lib/brandKits";
import { kitColorProblems } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { FileChoice } from "@/components/steps/step-fields";
import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { ColorField, ExtraColors, type FieldProps, FileField, FontField } from "./kit-fields";
import { KitField, KitSection } from "./kit-layout";
import { SpellingWords } from "./spelling-words";
import { KitPicks } from "./kit-picks";
import { ReadableWarnings } from "./readable-warnings";
import { KitPreview } from "./kit-preview";
import { MusicLibrary } from "./music-library";

type Loaded = NonNullable<ReturnType<typeof useQuery<typeof api.style.brandKits.get>>>;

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
    <KitSection
      title="You On Camera"
      description="Your name lower third in videos made with Brand: Me. Left empty, your account name and profile title are used."
    >
      <KitField label="Name" htmlFor="kit-person-name" description="As it shows under you.">
        <Input
          id="kit-person-name"
          value={person.name ?? ""}
          onChange={(event) => set("name", event.target.value)}
          placeholder={onCamera.name || "Your name"}
          maxLength={60}
          autoComplete="off"
        />
      </KitField>
      <KitField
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
        />
      </KitField>
      <KitField label="Headshot" description="A photo of you, for cards that show who is talking.">
        <div className="flex flex-col gap-1">
          <FileChoice
            id="kit-person-headshot"
            label="Headshot"
            value={person.headshot ?? ""}
            onChange={(next) => set("headshot", next)}
            upload="image"
            preview
          />
        </div>
      </KitField>
    </KitSection>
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

type Field = FieldProps;

function LogosSection(field: Field) {
  return (
    <KitSection
      title="Logos"
      columns={3}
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
    </KitSection>
  );
}

function ColoursSection(field: Field) {
  // A client's kit or yours is read with the team's colours under it, as its videos get them.
  const colors = { ...field.team?.colors, ...field.kit.colors };
  return (
    <KitSection title="Colours" description="Text, cards and motion graphics use these.">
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
      <ReadableWarnings
        className="sm:col-span-2"
        problems={kitColorProblems(colors)}
        disabled={field.disabled}
        onUse={(key, color) =>
          field.onChange({ ...field.kit, colors: { ...field.kit.colors, [key]: color } })
        }
      />
    </KitSection>
  );
}

function FontsSection(field: Field) {
  return (
    <KitSection title="Fonts" columns={3} description="Left empty, text uses The Bold Font.">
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
    </KitSection>
  );
}

function OpeningSection(field: Field) {
  return (
    <KitSection
      title="Opening And Closing"
      columns={3}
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
    </KitSection>
  );
}

/** What the Music part says, by whose kit it is. */
export function musicNote(loaded: Pick<Loaded, "mine" | "clientId">): string {
  if (loaded.mine) return "Tracks set here replace your team's library for your own videos.";
  if (loaded.clientId !== null)
    return "Tracks set here replace your team's library for this client.";
  return "A step that adds music lets you pick a track by name, and uses the first one until you do.";
}

function MusicSection({
  loaded,
  layered,
  kit,
  team,
  onChange,
  disabled,
}: Field & { loaded: Loaded; layered: boolean }) {
  const fromTeam = layered && !kit.music?.length ? (team?.music ?? []) : [];
  return (
    <KitSection
      title="Music"
      columns={1}
      description={musicNote(loaded)}
      data-tour-step-id="tour-brand-music"
    >
      <div className="flex flex-col gap-2">
        <MusicLibrary
          music={kit.music ?? []}
          onChange={(music) => onChange({ ...kit, music })}
          canEdit={!disabled}
        />
        {fromTeam.length > 0 && (
          <span className="text-muted-foreground text-xs" data-from-team>
            From your team&apos;s kit: {fromTeam.map((track) => track.name).join(", ")}
          </span>
        )}
      </div>
    </KitSection>
  );
}

function SaveBar({
  canEdit,
  pending,
  changed,
  onUndo,
}: {
  canEdit: boolean;
  pending: boolean;
  changed: boolean;
  onUndo: () => void;
}) {
  return (
    <div className="bg-background/90 sticky bottom-0 flex items-center gap-3 py-3 backdrop-blur">
      {canEdit ? (
        <>
          <Button type="submit" disabled={pending || !changed}>
            {pending ? "Saving" : "Save brand kit"}
          </Button>
          {changed && (
            <Button type="button" variant="ghost" onClick={onUndo}>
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
  );
}

/** The name lower third in your own kit: what is typed, else your account name and title. */
function lowerThirdOf(kit: BrandKit, onCamera: Loaded["onCamera"]) {
  if (!onCamera) return null;
  return {
    name: kit.person?.name?.trim() || onCamera.name,
    title: kit.person?.title?.trim() || onCamera.title,
  };
}

/** Saves what was typed into this kit, then goes back to what is saved. */
function useKitSave(loaded: Loaded, organizationId: string) {
  const save = useMutation(api.style.brandKits.save);
  const [typed, setTyped] = useState<BrandKit | null>(null);
  const [pending, setPending] = useState(false);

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

  return { typed, setTyped, pending, onSubmit };
}

function Editor({ loaded, organizationId }: { loaded: Loaded; organizationId: string }) {
  const { typed, setTyped, pending, onSubmit } = useKitSave(loaded, organizationId);
  const kit = typed ?? loaded.own;
  const team = loaded.team;
  // A client's kit and yours fill in on top of the team's.
  const layered = loaded.clientId !== null || loaded.mine;
  const field = { kit, team, onChange: setTyped, disabled: !loaded.canEdit };
  // The preview shows what videos get: what is typed here, on top of the team's kit.
  const shown = layered ? stack(team ?? {}, cleaned(kit)) : cleaned(kit);
  const onCamera = loaded.onCamera;
  const lowerThird = lowerThirdOf(kit, onCamera);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-10">
      {!layered && <StartPageTour tourId="brand" />}
      <div className="flex flex-col gap-6 lg:flex-row-reverse lg:items-start lg:gap-8">
        <div className="lg:sticky lg:top-6" data-tour-step-id="tour-brand-welcome">
          <KitPreview
            kit={shown}
            name={loaded.mine ? (lowerThird?.name ?? "You") : loaded.name}
            {...(loaded.mine ? { label: "Preview of my brand kit" } : {})}
            lowerThird={lowerThird}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {onCamera && <YouOnCamera kit={kit} onCamera={onCamera} onChange={setTyped} />}
          <LogosSection {...field} />
          <ColoursSection {...field} />
          <FontsSection {...field} />
          <KitPicks organizationId={organizationId} captions={loaded.captions} {...field} />
          <OpeningSection {...field} />
          {!layered && (
            <SpellingWords
              words={kit.spelling ?? []}
              onChange={(spelling) => setTyped({ ...kit, spelling })}
              disabled={!loaded.canEdit}
            />
          )}
          <MusicSection loaded={loaded} layered={layered} {...field} />
        </div>
      </div>
      <SaveBar
        canEdit={loaded.canEdit}
        pending={pending}
        changed={typed !== null}
        onUndo={() => setTyped(null)}
      />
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
  const loaded = useQuery(api.style.brandKits.get, {
    organizationId: team.id,
    ...(clientId ? { clientId } : {}),
    ...(mine ? { mine: true } : {}),
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="icon" className="-ml-2">
          <Link href={clientId ? `/clients/${clientId}` : "/brand"} transitionTypes={["nav-back"]}>
            <ArrowLeft />
            <span className="sr-only">{clientId ? "Back to client" : "Back to brand kits"}</span>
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
          <Link href="/clients" className="underline underline-offset-4">
            Back to clients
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
