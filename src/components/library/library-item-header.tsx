"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { formatMoment } from "@takewon/automation-core";
import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Copy, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { CopyLookFromUpload } from "@/components/looks/look-study";
import { PlatformTag } from "@/components/platform-tag";
import { Button } from "@/components/ui/button";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UploadFrame } from "@/components/uploads/upload-media";

import { KIND_LABELS, ShortId, sourceLabel } from "./library-media";
import { RunMenu, Title } from "./library-item-facts";
import { StoredElsewhere } from "./stored-elsewhere";
import { type Work, WorkRow } from "./work-status";

type Item = NonNullable<FunctionReturnType<typeof api.library.library.get>>;

/**
 * Two rows, as an asset page in Frame.io or Air: the name with its actions, then what it
 * is and what is being done with it.
 */
export function ItemHeader({
  item,
  teamId,
  works,
  onDelete,
}: {
  item: Item;
  teamId: string;
  works: Work[];
  onDelete: () => void;
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon" className="-ml-2 shrink-0">
            <Link href="/library" aria-label="Back to Library">
              <ArrowLeft />
            </Link>
          </Button>
          <ShortId id={item.shortId} className="shrink-0" />
          <Title itemId={item._id} title={item.title} />
          <StoredElsewhere where={item.storedElsewhere} />
          {item.platform && <PlatformTag platform={item.platform} />}
        </div>
        <ItemActions item={item} teamId={teamId} onDelete={onDelete} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ItemSource item={item} />
        <WorkRow works={works} />
      </div>
    </header>
  );
}

/** Run, copy the look, copy a link, delete. */
function ItemActions({
  item,
  teamId,
  onDelete,
}: {
  item: Item;
  teamId: string;
  onDelete: () => void;
}) {
  const linkFor = useAction(api.library.storage.linkFor);
  async function copyLink(uploadId: Id<"uploads">) {
    try {
      await navigator.clipboard.writeText(await linkFor({ uploadId }));
      toast.success("Link copied. It works for seven days.");
    } catch {
      toast.error("The link could not be copied.");
    }
  }
  return (
    <div className="flex flex-wrap items-start gap-1">
      <RunMenu itemId={item._id} teamId={teamId} />
      {item.upload && item.kind === "video" && item.details?.hasVideo !== false && (
        <CopyLookFromUpload upload={{ _id: item.upload._id, fileName: item.upload.fileName }} />
      )}
      {item.upload && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => void copyLink(item.upload!._id)}
        >
          <Copy />
          Copy link
        </Button>
      )}
      <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onDelete}>
        <Trash2 />
        Delete
      </Button>
    </div>
  );
}

/** What the file is, where it came from, what it was made from and how long it runs. */
function ItemSource({ item }: { item: Item }) {
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-sm">
      <span>{KIND_LABELS[item.kind]}</span>
      <span aria-hidden="true">·</span>
      {item.sourceUrl ? (
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-foreground underline-offset-4 hover:underline"
        >
          {sourceLabel(item)}
        </a>
      ) : (
        <span>{sourceLabel(item)}</span>
      )}
      {item.parent && (
        <>
          <span aria-hidden="true">·</span>
          <span>
            from{" "}
            <Link
              href={`/library/${item.parent._id}`}
              className="text-foreground underline-offset-4 hover:underline"
            >
              {item.parent.shortId} {item.parent.title}
            </Link>
          </span>
        </>
      )}
      {item.details?.duration !== undefined && (
        <>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatMoment(item.details.duration)}</span>
        </>
      )}
    </p>
  );
}

/** The tabs beside the player; each shows only when it has something in it. */
export function ItemTabList({
  words,
  storyboard,
  thumbnails,
  runs,
  made,
}: {
  /** The words tab's name, or null for a file with no words. */
  words: string | null;
  storyboard: boolean;
  thumbnails: boolean;
  /** How many runs used the file, or null until they load. */
  runs: number | null;
  made: number;
}) {
  return (
    <TabsList variant="line" className="h-9 max-w-full justify-start overflow-x-auto">
      <TabsTrigger value="details">Details</TabsTrigger>
      {words && <TabsTrigger value="words">{words}</TabsTrigger>}
      {storyboard && <TabsTrigger value="storyboard">Storyboard</TabsTrigger>}
      {thumbnails && <TabsTrigger value="thumbnails">Thumbnails</TabsTrigger>}
      {runs !== null && (
        <TabsTrigger value="runs">
          Runs
          {runs > 0 && <span className="text-muted-foreground tabular-nums">{runs}</span>}
        </TabsTrigger>
      )}
      {made > 0 && (
        <TabsTrigger value="made">
          Made from this
          <span className="text-muted-foreground tabular-nums">{made}</span>
        </TabsTrigger>
      )}
    </TabsList>
  );
}

/** Files made from this one, each a picture that opens it. */
export function MadeFromThis({
  files,
  links,
}: {
  files: Item["children"];
  links: Map<string, string>;
}) {
  return (
    <section aria-label="Made from this">
      <ul className="grid grid-cols-2 gap-x-3 gap-y-4">
        {files.map((child) => (
          <li key={child._id} className="flex min-w-0 flex-col gap-2">
            <Link
              href={`/library/${child._id}`}
              className="overflow-hidden rounded-lg"
              aria-label={`Open ${child.shortId} ${child.title}`}
            >
              <UploadFrame kind={child.kind} url={links.get(child._id)} />
            </Link>
            <div className="flex min-w-0 items-center gap-2">
              <ShortId id={child.shortId} />
              <span className="truncate text-sm">{child.title}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
