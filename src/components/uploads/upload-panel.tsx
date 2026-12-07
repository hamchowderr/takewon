"use client";

import { ArrowLeft, Link2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { AppTile, type ConnectedApp, YouTubeLogo } from "@/components/brand-logos";
import { Button } from "@/components/ui/button";
import { settingsHref } from "@/components/settings/settings-pages";
import { cn } from "@/lib/utils";

import { PasteLink } from "./paste-link";
import type { Uploader } from "./uploader";

/**
 * The places takewon brings files in from, past the drop area: links to a post on a video
 * site, and the apps whose recordings and folders come into the Library once connected.
 * Only what takewon really does: each app tile opens that app's own page in Settings.
 */
export const UPLOAD_APPS: { app: ConnectedApp; label: string }[] = [
  { app: "google-drive", label: "Google Drive" },
  { app: "dropbox", label: "Dropbox" },
  { app: "onedrive", label: "OneDrive" },
  { app: "zoom", label: "Zoom" },
  { app: "google-meet", label: "Google Meet" },
  { app: "microsoft", label: "Microsoft Teams" },
];

const TILE =
  "bg-background hover:bg-accent focus-visible:ring-ring/50 flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl px-2 py-3 text-center text-sm font-medium outline-none transition-colors focus-visible:ring-3";

function Tile({
  icon,
  label,
  onClick,
  href,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
}) {
  const inside = (
    <>
      {icon}
      <span className="leading-tight">{label}</span>
    </>
  );
  return (
    <li className="contents">
      {href ? (
        <Link href={href} className={TILE}>
          {inside}
        </Link>
      ) : (
        <button type="button" className={TILE} onClick={onClick}>
          {inside}
        </button>
      )}
    </li>
  );
}

/**
 * Bringing files in, as OneTake and Opus Clip lay it out: one big place to drop or choose
 * files, and under it a tile for every other place a video can come from. A link tile swaps
 * the tiles for the link field; an app tile opens where that app is connected.
 */
export function UploadPanel({
  uploader,
  heading,
  onBrought,
  className,
}: {
  uploader: Uploader;
  /** A line over the drop area, such as "Nothing in the library yet". */
  heading?: string;
  /** Called once files or a link are on their way, so a dialog holding the panel can close. */
  onBrought?: () => void;
  className?: string;
}) {
  const [view, setView] = useState<"tiles" | "link">("tiles");

  if (view === "link") {
    return (
      <div data-upload-area className={cn("flex flex-col gap-4", className)}>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 self-start"
          onClick={() => setView("tiles")}
        >
          <ArrowLeft />
          All the ways in
        </Button>
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-sm">
            A post on YouTube, TikTok, Instagram, X, Facebook, LinkedIn or another video site. It
            shows in your Library once it is in.
          </p>
          <PasteLink onBrought={onBrought} />
        </div>
      </div>
    );
  }

  return (
    <div
      data-upload-area
      data-dragging={uploader.dragging}
      // A drop lands on the page's own drop target; a dialog holding the panel then closes.
      onDrop={() => onBrought?.()}
      className={cn(
        "bg-surface data-[dragging=true]:bg-accent/60 flex flex-col gap-3 rounded-2xl p-3 transition-colors sm:p-4",
        className,
      )}
    >
      <div className="flex flex-col items-center gap-3 rounded-xl px-4 py-8 text-center sm:py-10">
        <UploadCloud className="text-muted-foreground size-8" aria-hidden="true" />
        {heading && <p className="text-sm font-medium">{heading}</p>}
        {/* A phone has nothing to drag from: its picker opens the camera roll and the camera. */}
        <p className="text-muted-foreground text-sm pointer-coarse:hidden">
          Drop videos, sounds or pictures here, or choose them from your computer.
        </p>
        <p className="text-muted-foreground hidden text-sm pointer-coarse:block">
          Choose videos and photos from your phone.
        </p>
        <Button
          size="sm"
          className="pointer-coarse:h-11 pointer-coarse:w-full pointer-coarse:max-w-xs pointer-coarse:text-base"
          onClick={() => {
            void uploader.choose();
            onBrought?.();
          }}
        >
          Choose files
        </Button>
      </div>
      <ul
        aria-label="Or bring it in from"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
      >
        <Tile
          icon={
            <span className="bg-muted flex size-9 items-center justify-center rounded-lg">
              <Link2 className="size-5" aria-hidden="true" />
            </span>
          }
          label="Link"
          onClick={() => setView("link")}
        />
        <Tile
          icon={
            <span className="bg-muted flex size-9 items-center justify-center rounded-lg">
              <YouTubeLogo className="size-6 text-[#FF0000]" />
            </span>
          }
          label="YouTube"
          onClick={() => setView("link")}
        />
        {UPLOAD_APPS.map(({ app, label }) => (
          <Tile
            key={app}
            icon={<AppTile app={app} small />}
            label={label}
            href={settingsHref(app)}
          />
        ))}
      </ul>
    </div>
  );
}
