"use client";

import { api } from "@convex/_generated/api";
import { siteName } from "@convex/lib/cookiesTxt";
import type { Id } from "@convex/_generated/dataModel";
import { useAction } from "convex/react";
import { Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";

export type LibraryKind = "video" | "audio" | "image" | "other";

// The backend signs up to this many links per call.
const BATCH = 25;
// Links are signed for six hours; ask again a little before that.
const FRESH_FOR_MS = 5 * 60 * 60 * 1000;

type Link = { url: string; at: number };

/**
 * Signed links already fetched in this tab, by team and file, shared by every page that
 * shows library files. A file opened from the Library list plays at once, with no second
 * signing request; two places asking for one file at once share a single request.
 */
const signed = new Map<string, Link>();
const pending = new Map<string, Promise<void>>();
const linkKey = (organizationId: string, itemId: string) => `${organizationId}:${itemId}`;

function freshLink(organizationId: string, itemId: string, now: number): Link | undefined {
  const link = signed.get(linkKey(organizationId, itemId));
  return link && now - link.at <= FRESH_FOR_MS ? link : undefined;
}

/** Forgets every signed link, for tests. */
export function forgetLibraryLinks() {
  signed.clear();
  pending.clear();
}

/** Links to show and play library files, asked for in batches as files appear on screen. */
export function useLibraryLinks(
  organizationId: string,
  items: { _id: Id<"libraryItems">; kind: LibraryKind }[] | undefined,
): Map<Id<"libraryItems">, string> {
  const previewLinks = useAction(api.library.library.previewLinks);
  // Bumped when links this hook waits for arrive, so it reads the shared store again.
  const [version, setVersion] = useState(0);
  const wantedKey = (items ?? [])
    .filter((item) => item.kind !== "other")
    .map((item) => item._id)
    .join(",");

  useEffect(() => {
    const now = Date.now();
    const wanted = wantedKey.split(",").filter(Boolean) as Id<"libraryItems">[];
    let live = true;
    const waits: Promise<void>[] = [];
    const missing: Id<"libraryItems">[] = [];
    for (const id of wanted) {
      if (freshLink(organizationId, id, now)) continue;
      const asked = pending.get(linkKey(organizationId, id));
      if (asked) waits.push(asked);
      else missing.push(id);
    }
    for (let start = 0; start < missing.length; start += BATCH) {
      const itemIds = missing.slice(start, start + BATCH);
      const request = previewLinks({ organizationId, itemIds })
        .then((answer) => {
          for (const link of answer) {
            signed.set(linkKey(organizationId, link.itemId), { url: link.url, at: now });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          for (const id of itemIds) pending.delete(linkKey(organizationId, id));
        });
      for (const id of itemIds) pending.set(linkKey(organizationId, id), request);
      waits.push(request);
    }
    if (waits.length > 0) {
      void Promise.all(waits).then(() => live && setVersion((count) => count + 1));
    }
    return () => {
      live = false;
    };
  }, [organizationId, previewLinks, wantedKey]);

  return useMemo(() => {
    // An older link stays on screen until its fresh one arrives.
    const links = new Map<Id<"libraryItems">, string>();
    for (const id of wantedKey.split(",").filter(Boolean) as Id<"libraryItems">[]) {
      const link = signed.get(linkKey(organizationId, id));
      if (link) links.set(id, link.url);
    }
    return links;
    // version: read the shared store again once asked-for links arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, wantedKey, version]);
}

export const KIND_LABELS: Record<LibraryKind, string> = {
  video: "Video",
  audio: "Sound",
  image: "Picture",
  other: "File",
};

export type LibraryFrom =
  | "computer"
  | "zoom"
  | "google_meet"
  | "microsoft"
  | "dropbox"
  | "google_drive"
  | "onedrive"
  | "link"
  | "slack"
  | "discord"
  | "telegram"
  | "teams_chat";

/** Each place an upload can come from, as the From filter and the files name it. */
export const FROM_LABELS: Record<LibraryFrom, string> = {
  computer: "Uploaded",
  zoom: "Zoom",
  google_meet: "Google Meet",
  microsoft: "Microsoft Teams",
  dropbox: "Dropbox",
  google_drive: "Google Drive",
  onedrive: "OneDrive",
  link: "Links",
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  teams_chat: "Teams chat",
};

/** Where a file came from, in a few words. */
export function sourceLabel(item: {
  source: "upload" | "automation";
  kind: LibraryKind;
  automationName: string | null;
  from?: LibraryFrom | null;
  fromSite?: string | null;
}): string {
  if (item.source === "upload") {
    if (!item.from || item.from === "computer") return "Uploaded";
    // A video from a link is named by its site: "From YouTube".
    if (item.from === "link")
      return item.fromSite ? `From ${siteName(item.fromSite)}` : "From a link";
    return `From ${FROM_LABELS[item.from]}`;
  }
  return item.automationName ? `Made by ${item.automationName}` : "Made by an automation";
}

/** The short ID, as a quiet label people can read out: "C99". */
export function ShortId({ id, className }: { id: string; className?: string }) {
  return (
    <span
      className={cn(
        "bg-muted text-muted-foreground inline-flex h-5 items-center rounded-md px-1.5 font-mono text-[11px] font-medium tabular-nums",
        className,
      )}
    >
      {id}
    </span>
  );
}

/**
 * Stars from one to five. Pressing the star already given takes the rating away. Shown
 * read-only when there is nothing to change it with.
 */
export function StarRating({
  value,
  onChange,
  label,
  size = "sm",
}: {
  value: number | null;
  onChange?: (next: number | null) => void;
  label: string;
  size?: "sm" | "md";
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  const icon = size === "md" ? "size-5" : "size-4";
  if (!onChange) {
    if (!value) return null;
    return (
      <span className="inline-flex items-center gap-0.5" aria-label={`${value} of 5 stars`}>
        {Array.from({ length: value }, (_, index) => (
          <Star key={index} className="size-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
        ))}
      </span>
    );
  }
  return (
    <RadioGroup
      value={value === null ? "" : String(value)}
      onValueChange={(next) => onChange(Number(next))}
      orientation="horizontal"
      className="inline-flex w-auto items-center gap-0"
      aria-label={label}
      onPointerLeave={() => setHover(null)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <RadioGroupPrimitive.Item
          key={star}
          value={String(star)}
          aria-label={star === 1 ? "1 star" : `${star} stars`}
          className="focus-visible:ring-ring/50 rounded p-0.5 outline-none focus-visible:ring-2 pointer-coarse:p-2.5"
          onPointerEnter={() => setHover(star)}
          // Picking the stars already picked clears the rating.
          onClick={() => value === star && onChange(null)}
        >
          <Star
            className={cn(
              icon,
              "transition-colors",
              star <= shown ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40",
            )}
            aria-hidden="true"
          />
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroup>
  );
}
