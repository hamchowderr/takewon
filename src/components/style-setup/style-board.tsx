"use client";

import { api } from "@convex/_generated/api";
import {
  type CaptionSize,
  captionLookFor,
  colorProblem,
  getPreset,
  SOURCE_WORDS,
  type ProposalField,
  type StyleProposal,
  textOn,
} from "@takewon/automation-core";
import { useAction, useQuery } from "convex/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { CaptionPreview } from "@/components/settings/caption-preview";
import { ExampleSources } from "@/components/settings/example-pane";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/** A short clip with no captions or graphics, for a team with no video of its own yet. */
export const EXAMPLE_FRAME = "/examples/captions/plain.mp4";

/**
 * The team's newest finished video, as a link to play, so the style board shows the
 * style on its own footage. Null while looking; the example clip when there is none.
 */
function useOwnFrame(): { src: string; own: boolean } | null {
  const team = useActiveTeam();
  const uploads = useQuery(api.library.storage.listUploads, { organizationId: team.id });
  const previewLinks = useAction(api.library.storage.previewLinks);
  const latest = useMemo(
    () =>
      uploads?.find(
        (upload) =>
          upload.status === "ready" &&
          upload.purpose !== "brand" &&
          upload.contentType.startsWith("video/"),
      ) ?? null,
    [uploads],
  );
  const [link, setLink] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!latest) return;
    let live = true;
    previewLinks({ organizationId: team.id, uploadIds: [latest._id] })
      .then((links) => live && setLink({ id: latest._id, url: links[0]?.url ?? null }))
      .catch(() => live && setLink({ id: latest._id, url: null }));
    return () => {
      live = false;
    };
  }, [latest, previewLinks, team.id]);
  if (uploads === undefined) return null;
  if (!latest) return { src: EXAMPLE_FRAME, own: false };
  if (link?.id !== latest._id) return null;
  return link.url ? { src: link.url, own: true } : { src: EXAMPLE_FRAME, own: false };
}

/** Loads the board's fonts from Google Fonts, so a font from the guide is seen, not named. */
function GoogleFonts({ families }: { families: string[] }) {
  const href = useMemo(() => {
    const unique = [...new Set(families.filter(Boolean))];
    if (unique.length === 0) return null;
    const query = unique
      .map((family) => `family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@400;600;700`)
      .join("&");
    return `https://fonts.googleapis.com/css2?${query}&display=swap`;
  }, [families]);
  return href ? <link rel="stylesheet" href={href} data-board-fonts /> : null;
}

function Source({ proposal, field }: { proposal: StyleProposal; field: ProposalField }) {
  const source = proposal.sources[field];
  if (!source) return null;
  return (
    <span className="text-muted-foreground text-xs" data-source={source}>
      {SOURCE_WORDS[source]}
    </span>
  );
}

function Tile({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("bg-surface flex flex-col gap-3 rounded-2xl p-4", className)}
      aria-label={title}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A still from the clip: the video, paused a little way in. */
function Still({
  src,
  children,
  className,
}: {
  src: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-black", className)}>
      <video
        muted
        playsInline
        preload="metadata"
        aria-hidden="true"
        className="absolute inset-0 size-full object-cover"
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (Number.isFinite(video.duration))
            video.currentTime = Math.min(video.duration * 0.3, 8);
        }}
      >
        {src.startsWith("/examples/") ? <ExampleSources src={src} /> : <source src={src} />}
      </video>
      {children}
    </div>
  );
}

const SIZE_OF: Record<string, CaptionSize> = { classic: "small", word_by_word: "one_word" };

const COLOR_ROWS = [
  ["primary", "Main"],
  ["accent", "Second"],
  ["text", "Text"],
  ["background", "Background"],
] as const;

function Swatch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [typed, setTyped] = useState(value.toUpperCase());
  // The picker or another control changed the colour: show it in the box too.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if (typed.trim().toLowerCase() !== value) setTyped(value.toUpperCase());
  }
  const problem = colorProblem(typed);
  return (
    <div className="flex items-center gap-3" data-swatch={label}>
      <input
        type="color"
        aria-label={`${label} colour`}
        value={value}
        onChange={(event) => onChange(event.target.value.toLowerCase())}
        className="size-9 shrink-0 cursor-pointer rounded-lg bg-transparent"
      />
      <span className="w-24 text-sm">{label}</span>
      <Input
        aria-label={`${label} colour value`}
        value={typed}
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          setTyped(event.target.value);
          if (!colorProblem(event.target.value)) onChange(event.target.value.trim().toLowerCase());
        }}
        className="h-8 w-28 font-mono text-sm"
      />
    </div>
  );
}

/**
 * The style board: the proposed brand drawn on the team's own footage (captions and a
 * lower third on a still from its newest video), a title card and an end card, with the
 * colours, fonts and logo beside them to change. Nothing is saved from here.
 */
export function StyleBoard({
  proposal,
  logoCandidates,
  onChange,
}: {
  proposal: StyleProposal;
  logoCandidates: string[];
  onChange: (next: StyleProposal) => void;
}) {
  const frame = useOwnFrame();
  const { colors, fonts } = proposal;
  const size: CaptionSize = SIZE_OF[proposal.caption.style ?? ""] ?? "big";
  const preset = getPreset(proposal.motion.preset);
  const name = proposal.name ?? "Your brand";
  const logos = [...new Set([...(proposal.logo ? [proposal.logo] : []), ...logoCandidates])].slice(
    0,
    6,
  );

  const setColor = (key: (typeof COLOR_ROWS)[number][0], value: string) => {
    const nextColors = { ...colors, [key]: value };
    onChange({
      ...proposal,
      colors: nextColors,
      caption: key === "primary" ? captionLookFor(size, value, fonts.body) : proposal.caption,
    });
  };
  const setFont = (key: "heading" | "body", value: string) => {
    const nextFonts = { ...fonts, [key]: value };
    onChange({
      ...proposal,
      fonts: nextFonts,
      caption:
        key === "body"
          ? { ...proposal.caption, font_family: value.trim() || undefined }
          : proposal.caption,
    });
  };

  return (
    <div className="flex flex-col gap-4" data-board>
      <GoogleFonts families={[fonts.heading, fonts.body]} />
      <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
        <Tile
          title="On your video"
          aside={
            frame && (
              <span className="text-muted-foreground text-xs">
                {frame.own ? "Your newest upload" : "An example clip until you upload one"}
              </span>
            )
          }
        >
          <div className="flex gap-4">
            {frame ? (
              <Still src={frame.src} className="h-[384px] w-[216px] shrink-0">
                <CaptionPreview
                  look={proposal.caption}
                  font={fonts.body}
                  zoom={2}
                  className="absolute inset-0 rounded-none bg-none"
                />
                <div
                  data-piece="lower-third"
                  className="absolute top-[14%] left-3 rounded-md px-2.5 py-1 text-xs font-semibold"
                  style={{
                    background: colors.primary,
                    color: textOn(colors.primary),
                    fontFamily: fonts.heading,
                  }}
                >
                  {proposal.handles.tiktok ? `@${proposal.handles.tiktok}` : name}
                </div>
              </Still>
            ) : (
              <Skeleton className="h-[384px] w-[216px] shrink-0 rounded-xl" />
            )}
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-sm">Captions</span>
                <Segmented
                  aria-label="Caption size"
                  value={size}
                  onValueChange={(next) =>
                    onChange({
                      ...proposal,
                      caption: captionLookFor(next, colors.primary, fonts.body),
                    })
                  }
                  options={[
                    { value: "small", label: "Small" },
                    { value: "big", label: "Big words" },
                    { value: "one_word", label: "One word" },
                  ]}
                  className="w-72 max-w-full"
                />
                <Source proposal={proposal} field="caption" />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm">Motion graphics</span>
                <span
                  className="text-muted-foreground text-sm"
                  data-motion={proposal.motion.preset}
                >
                  {preset?.name ?? proposal.motion.preset},{" "}
                  {proposal.motion.busy === "busy" ? "busy" : proposal.motion.busy}
                </span>
                <Source proposal={proposal} field="motion" />
              </div>
            </div>
          </div>
        </Tile>
        <div className="grid gap-4 sm:grid-cols-2">
          <Tile title="Title card">
            <div
              data-piece="title-card"
              className="flex aspect-video flex-col justify-center gap-1 rounded-xl px-6"
              style={{ background: colors.background, color: colors.text }}
            >
              <span
                className="text-2xl leading-tight font-bold tracking-tight"
                style={{ fontFamily: fonts.heading }}
              >
                {name}
              </span>
              <span className="text-sm" style={{ fontFamily: fonts.body, color: colors.primary }}>
                {proposal.callToAction ?? "Episode one"}
              </span>
            </div>
          </Tile>
          <Tile title="End card">
            <div
              data-piece="end-card"
              className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl px-6 text-center"
              style={{ background: colors.primary, color: textOn(colors.primary) }}
            >
              {proposal.logo && (
                // A logo from another site: shown as it is, not through the image optimiser.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={proposal.logo} alt="" className="size-10 rounded-lg object-contain" />
              )}
              <span className="text-lg font-bold" style={{ fontFamily: fonts.heading }}>
                {name}
              </span>
              {proposal.link && (
                <span className="text-xs opacity-80" style={{ fontFamily: fonts.body }}>
                  {proposal.link.replace(/^https?:\/\//, "")}
                </span>
              )}
            </div>
          </Tile>
          <Tile title="Colours" aside={<Source proposal={proposal} field="colors" />}>
            <div className="flex flex-col gap-2">
              {COLOR_ROWS.map(([key, label]) => (
                <Swatch
                  key={key}
                  label={label}
                  value={colors[key] ?? colors.primary}
                  onChange={(value) => setColor(key, value)}
                />
              ))}
            </div>
          </Tile>
          <Tile title="Fonts" aside={<Source proposal={proposal} field="fonts" />}>
            <div className="flex flex-col gap-3">
              {(["heading", "body"] as const).map((key) => (
                <label key={key} className="flex flex-col gap-1">
                  <span
                    className="text-xl"
                    style={{ fontFamily: fonts[key], fontWeight: key === "heading" ? 700 : 400 }}
                  >
                    {key === "heading" ? "Headings look like this" : "Body text looks like this"}
                  </span>
                  <Input
                    aria-label={key === "heading" ? "Heading font" : "Body font"}
                    value={fonts[key]}
                    onChange={(event) => setFont(key, event.target.value)}
                    className="h-8 w-48 text-sm"
                  />
                </label>
              ))}
            </div>
          </Tile>
        </div>
      </div>
      {logos.length > 0 && (
        <Tile title="Logo" aside={<Source proposal={proposal} field="logo" />}>
          <RadioGroup
            value={proposal.logo ?? ""}
            onValueChange={(logo) => onChange({ ...proposal, logo })}
            aria-label="Logo"
            className="flex flex-wrap gap-2"
          >
            {logos.map((logo) => (
              <RadioGroupPrimitive.Item
                key={logo}
                value={logo}
                className={cn(
                  "focus-visible:ring-ring/50 flex size-16 items-center justify-center rounded-xl bg-background p-2 outline-none focus-visible:ring-3",
                  proposal.logo === logo && "ring-picked ring-2",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroup>
        </Tile>
      )}
    </div>
  );
}
