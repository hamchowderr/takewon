"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

import { useAction, useMutation, useQuery } from "convex/react";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { FileRuns } from "./file-runs";
import { Thumbnails } from "./thumbnails";
import { ORIGINAL } from "./translations";
import { UploadStoryboard } from "@/components/storyboard/storyboard-view";

import { type LibraryKind, useLibraryLinks } from "./library-media";

import {
  DeleteItemDialog,
  DetailsTab,
  ItemPlayer,
  itemParts,
  itemWorks,
  type Tab,
} from "./library-item-panels";
import { WordsTab } from "./library-words";
import { ItemHeader, ItemTabList, MadeFromThis } from "./library-item-header";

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
  const item = useQuery(api.library.library.get, { itemId });
  const deleteItem = useDeleteItem(team.id);
  const [deleting, setDeleting] = useState(false);
  const makeSearchable = useAction(api.library.library.makeSearchable);
  const [now, setNow] = useState(0);
  const [find, setFind] = useState(search ?? "");
  // Read the transcript line by line, or as the SRT or WebVTT file it makes.
  const [shown, setShown] = useState<"read" | "srt" | "vtt">("read");
  // The original words, or a translation of them by its language's code.
  const [language, setLanguage] = useState(ORIGINAL);
  // The tab beside the player; until one is picked, the words when there are any.
  const [tab, setTab] = useState<Tab | null>(null);
  const translations = useQuery(api.review.translations.list, { itemId }) ?? [];
  // The automations that ran on it, for the Runs tab and its count.
  const fileRuns = useQuery(api.library.library.runsOnFile, { itemId });
  const translation =
    language === ORIGINAL ? null : (translations.find((one) => one.language === language) ?? null);

  // Sign the file's link with the id from the address straight away, beside its record,
  // rather than after it: a plain file ("other") needs none once its kind is known.
  const kind = signableKind(item);
  const self = useMemo(() => [{ _id: itemId, kind }], [itemId, kind]);
  const links = useLibraryLinks(team.id, self);
  const childLinks = useLibraryLinks(team.id, item?.children);
  const url = item ? links.get(itemId) : undefined;

  const { media, seek } = usePlayer(url, at);

  if (item === undefined) {
    return <Skeleton className="h-96 rounded-xl" />;
  }
  if (item === null) return <GoneItem />;

  async function sendToSearch() {
    try {
      const sent = await makeSearchable({ organizationId: team.id, itemIds: [itemId] });
      if (sent === 0) toast.error("This file could not be sent. Try again in a minute.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The file could not be sent."));
    }
  }

  const { captions, hasWords, hasStoryboard, thumbnails, made } = itemParts(item);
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
      <ItemHeader item={item} teamId={team.id} works={works} onDelete={() => setDeleting(true)} />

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
            <ItemTabList
              words={hasWords ? (captions ? "Captions" : "Transcript") : null}
              storyboard={hasStoryboard}
              thumbnails={thumbnails.length > 0}
              runs={fileRuns ? fileRuns.runs.length : null}
              made={made.length}
            />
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
                  <MadeFromThis files={made} links={childLinks} />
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
          deleteItem(item);
        }}
      />
    </div>
  );
}

function GoneItem() {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm">This file is no longer in the library.</p>
      <Button asChild variant="secondary" size="sm">
        <Link href="/library">Back to the library</Link>
      </Button>
    </div>
  );
}

/** The player's element, and a seek that plays from a moment. Opened at a moment from search, it starts there once the file can play. */
function usePlayer(url: string | undefined, at: number | undefined) {
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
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

  function seek(seconds: number) {
    const element = media.current;
    if (!element) return;
    element.currentTime = seconds;
    void element.play().catch(() => {});
  }
  return { media, seek };
}

/** Deletes a library file and goes back to the library, or says why it could not. */
function useDeleteItem(teamId: string) {
  const router = useRouter();
  const remove = useMutation(api.library.library.remove);
  const deleteFiles = useAction(api.library.files.remove);
  return (item: { _id: Id<"libraryItems">; key: string | null; title: string }) => {
    // A file in the team's storage goes from there, and the library follows it.
    const done = item.key
      ? deleteFiles({ organizationId: teamId, keys: [item.key] }).then((result) => {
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
  };
}

/** What to sign the file's link as: a video until its record says otherwise. */
function signableKind(item: { kind: LibraryKind } | null | undefined): LibraryKind {
  if (item === null) return "other";
  return item?.kind ?? "video";
}
