"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { formatMoment } from "@takewon/automation-core";
import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowLeft, Copy, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CopyLookFromUpload } from "@/components/looks/look-study";
import { UploadFrame } from "@/components/uploads/upload-media";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { FileRuns } from "./file-runs";
import { Thumbnails } from "./thumbnails";
import { ORIGINAL } from "./translations";
import { UploadStoryboard } from "@/components/storyboard/storyboard-view";
import { PlatformTag } from "@/components/platform-tag";
import { KIND_LABELS, ShortId, sourceLabel, useLibraryLinks } from "./library-media";
import { StoredElsewhere } from "./stored-elsewhere";
import { WorkRow } from "./work-status";
import { RunMenu, Title } from "./library-item-facts";
import {
  DeleteItemDialog,
  DetailsTab,
  ItemPlayer,
  itemWorks,
  type Tab,
} from "./library-item-panels";
import { WordsTab } from "./library-words";

export function LibraryItemView({
  itemId,
  at,
  search,
}: {
  itemId: Id<"libraryItems">;
  at?: number;
  search?: string;
}) {
  const team = useActiveTeam();
  const router = useRouter();
  const item = useQuery(api.library.get, { itemId });
  const remove = useMutation(api.library.remove);
  const deleteFiles = useAction(api.files.remove);
  const linkFor = useAction(api.storage.linkFor);
  const [deleting, setDeleting] = useState(false);
  const makeSearchable = useAction(api.library.makeSearchable);
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [now, setNow] = useState(0);
  const [find, setFind] = useState(search ?? "");
  // Read the transcript line by line, or as the SRT or WebVTT file it makes.
  const [shown, setShown] = useState<"read" | "srt" | "vtt">("read");
  // The original words, or a translation of them by its language's code.
  const [language, setLanguage] = useState(ORIGINAL);
  // The tab beside the player; until one is picked, the words when there are any.
  const [tab, setTab] = useState<Tab | null>(null);
  const translations = useQuery(api.translations.list, { itemId }) ?? [];
  // The automations that ran on it, for the Runs tab and its count.
  const fileRuns = useQuery(api.library.runsOnFile, { itemId });
  const translation =
    language === ORIGINAL ? null : (translations.find((one) => one.language === language) ?? null);

  const self = useMemo(() => (item ? [{ _id: item._id, kind: item.kind }] : undefined), [item]);
  const links = useLibraryLinks(team.id, self);
  const childLinks = useLibraryLinks(team.id, item?.children);
  const url = item ? links.get(item._id) : undefined;

  // Opened at a moment from search: start there once the file can play.
  const started = useRef(false);
  useEffect(() => {
    const element = media.current;
    if (!element || !url || at === undefined || started.current) return;
    const go = () => {
      started.current = true;
      element.currentTime = at;
    };
    if (element.readyState > 0) go();
    else element.addEventListener("loadedmetadata", go, { once: true });
  }, [url, at]);

  async function copyLink(uploadId: Id<"uploads">) {
    try {
      await navigator.clipboard.writeText(await linkFor({ uploadId }));
      toast.success("Link copied. It works for seven days.");
    } catch {
      toast.error("The link could not be copied.");
    }
  }

  function seek(seconds: number) {
    const element = media.current;
    if (!element) return;
    element.currentTime = seconds;
    void element.play().catch(() => {});
  }

  if (item === undefined) {
    return <Skeleton className="h-96 rounded-xl" />;
  }
  if (item === null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm">This file is no longer in the library.</p>
        <Button asChild variant="secondary" size="sm">
          <Link href="/library">Back to the library</Link>
        </Button>
      </div>
    );
  }

  async function sendToSearch() {
    try {
      const sent = await makeSearchable({ organizationId: team.id, itemIds: [itemId] });
      if (sent === 0) toast.error("This file could not be sent. Try again in a minute.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The file could not be sent."));
    }
  }

  const speaks = item.kind === "video" || item.kind === "audio";
  // A caption file (SRT, WebVTT, ASS) shows its lines the same way; a line opens the video
  // it captions at that moment.
  const captions = item.captionFormat !== null;
  const hasWords = speaks || captions;
  const hasStoryboard = item.source === "upload" && speaks && !captions;
  // Thumbnails have their own tab, a row per version; everything else made from it is
  // under Made from this.
  const thumbnails = item.children.filter((child) => child.thumbnail);
  const made = item.children.filter((child) => !child.thumbnail);
  // Details come first: what the file is, then its words and what was made from it.
  // Opened from a search (at a moment, or for words) it goes straight to the words.
  const openTab =
    tab ?? (hasWords && (at !== undefined || search !== undefined) ? "words" : "details");

  const works = itemWorks(item, translations, (next, chosen) => {
    if (chosen) setLanguage(chosen);
    setTab(next);
  });

  return (
    <div className="flex flex-col gap-4">
      {/* Two rows, as an asset page in Frame.io or Air: the name with its actions, then
          what it is and what is being done with it. */}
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
          <div className="flex flex-wrap items-start gap-1">
            <RunMenu itemId={item._id} teamId={team.id} />
            {item.upload && item.kind === "video" && item.details?.hasVideo !== false && (
              <CopyLookFromUpload
                upload={{ _id: item.upload._id, fileName: item.upload.fileName }}
              />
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
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              Delete
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
          <WorkRow works={works} />
        </div>
      </header>

      <Tabs value={openTab} onValueChange={(next) => setTab(next as Tab)}>
        <div
          className={cn(
            "grid gap-6",
            openTab !== "storyboard" &&
              "lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_28rem]",
          )}
        >
          {/* The player stays put while the tabs beside it change; the storyboard has
              its own clips, so it takes the whole width. */}
          <div className={cn("min-w-0", openTab === "storyboard" && "hidden")}>
            <ItemPlayer item={item} url={url} teamId={team.id} media={media} onTime={setNow} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <TabsList variant="line" className="h-9 max-w-full justify-start overflow-x-auto">
              <TabsTrigger value="details">Details</TabsTrigger>
              {hasWords && (
                <TabsTrigger value="words">{captions ? "Captions" : "Transcript"}</TabsTrigger>
              )}
              {hasStoryboard && <TabsTrigger value="storyboard">Storyboard</TabsTrigger>}
              {thumbnails.length > 0 && <TabsTrigger value="thumbnails">Thumbnails</TabsTrigger>}
              {fileRuns && (
                <TabsTrigger value="runs">
                  Runs
                  {fileRuns.runs.length > 0 && (
                    <span className="text-muted-foreground tabular-nums">
                      {fileRuns.runs.length}
                    </span>
                  )}
                </TabsTrigger>
              )}
              {made.length > 0 && (
                <TabsTrigger value="made">
                  Made from this
                  <span className="text-muted-foreground tabular-nums">{made.length}</span>
                </TabsTrigger>
              )}
            </TabsList>
            <div
              data-details-panel
              className={cn(
                "min-w-0",
                // Beside the player on a wide screen the panel scrolls on its own, so the
                // page itself does not.
                openTab !== "storyboard" &&
                  "lg:max-h-[calc(100dvh-14.5rem)] lg:overflow-y-auto lg:pr-1",
              )}
            >
              {hasWords && (
                <TabsContent value="words">
                  <WordsTab
                    item={item}
                    translations={translations}
                    translation={translation}
                    onLanguage={setLanguage}
                    shown={shown}
                    onShown={setShown}
                    find={find}
                    onFind={setFind}
                    now={now}
                    seek={seek}
                    sendToSearch={() => void sendToSearch()}
                  />
                </TabsContent>
              )}

              {hasStoryboard && (
                <TabsContent value="storyboard">
                  <section className="flex flex-col gap-3" aria-label="Storyboard">
                    <UploadStoryboard
                      libraryItemId={item._id}
                      transcribed={item.searchable === "ready"}
                    />
                  </section>
                </TabsContent>
              )}

              {thumbnails.length > 0 && (
                <TabsContent value="thumbnails">
                  <Thumbnails files={thumbnails} links={childLinks} />
                </TabsContent>
              )}

              {made.length > 0 && (
                <TabsContent value="made">
                  <section aria-label="Made from this">
                    <ul className="grid grid-cols-2 gap-x-3 gap-y-4">
                      {made.map((child) => (
                        <li key={child._id} className="flex min-w-0 flex-col gap-2">
                          <Link
                            href={`/library/${child._id}`}
                            className="overflow-hidden rounded-lg"
                            aria-label={`Open ${child.shortId} ${child.title}`}
                          >
                            <UploadFrame kind={child.kind} url={childLinks.get(child._id)} />
                          </Link>
                          <div className="flex min-w-0 items-center gap-2">
                            <ShortId id={child.shortId} />
                            <span className="truncate text-sm">{child.title}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                </TabsContent>
              )}

              {fileRuns && (
                <TabsContent value="runs">
                  <FileRuns itemId={item._id} />
                </TabsContent>
              )}

              <TabsContent value="details">
                {/* One list of names and values, as Frame.io's Fields and Air's Details
                    panels: everything about the file at a glance, nothing to scroll. */}
                <DetailsTab item={item} teamId={team.id} />
              </TabsContent>
            </div>
          </div>
        </div>
      </Tabs>
      <DeleteItemDialog
        item={item}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={() => {
          setDeleting(false);
          // A file in the team's storage goes from there, and the library follows it.
          const done = item.key
            ? deleteFiles({ organizationId: team.id, keys: [item.key] }).then((result) => {
                if (result.leftBehind > 0) throw new Error("left behind");
              })
            : remove({ itemId: item._id });
          void done.then(
            () => {
              toast.success(`Deleted ${item.title}.`);
              router.push("/library");
            },
            (caught) => toast.error(errorMessage(caught, `${item.title} could not be deleted.`)),
          );
        }}
      />
    </div>
  );
}
