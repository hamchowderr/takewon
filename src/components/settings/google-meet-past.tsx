"use client";

import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/catalog";
import {
  byYear,
  isShort,
  type Past,
  PastFilters,
  pastSummary,
  PICTURES_AT_ONCE,
  PickBar,
  plural,
  SHORT_MINUTES,
  WatchRecording,
  type Whose,
  YearGroup,
} from "./google-meet-past-parts";

/** Whether a recording shows for the tab picked and the words searched. */
function matches(one: Past, whose: Whose, words: string) {
  if (whose === "mine" && one.sharedBy) return false;
  if (whose === "shared" && !one.sharedBy) return false;
  return !words || `${one.topic} ${one.sharedBy ?? ""}`.toLowerCase().includes(words);
}

/** Adds or takes away each of `ids`. */
function withMany(before: Set<string>, ids: string[], on: boolean) {
  const next = new Set(before);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Drive's pictures for the rows that are showing, asked for a few at a time. */
function usePictures(organizationId: string, showingKey: string) {
  const fetchPictures = useAction(api.integrations.googleMeet.thumbnails);
  const [pictures, setPictures] = useState<Map<string, string | null>>(new Map());
  const asked = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = showingKey.split(",").filter((id) => id && !asked.current.has(id));
    if (ids.length === 0) return;
    for (const id of ids) asked.current.add(id);
    void (async () => {
      for (let at = 0; at < ids.length; at += PICTURES_AT_ONCE) {
        const part = ids.slice(at, at + PICTURES_AT_ONCE);
        try {
          const found = await fetchPictures({ organizationId, driveFileIds: part });
          const got = new Map(found.map((one) => [one.driveFileId, one.picture] as const));
          setPictures((before) => new Map([...before, ...got]));
        } catch {
          // Pictures are a nicety: the list works without them. Ask again next time.
          for (const id of part) asked.current.delete(id);
        }
      }
    })();
  }, [showingKey, fetchPictures, organizationId]);
  return pictures;
}

/** What bringing recordings over did, in a few words. */
function broughtWords(result: {
  started: number;
  already: number;
  duplicate: number;
  missing: number;
}) {
  // Ones the team was already bringing in (the watcher can take them first) are on their way too.
  const said = [
    `${plural(result.started + result.already, "recording")} on the way to the Library`,
  ];
  if (result.duplicate) said.push(`${result.duplicate.toLocaleString()} already there`);
  if (result.missing) said.push(`${result.missing.toLocaleString()} no longer in Drive`);
  return said.join(", ");
}

/**
 * Every Meet recording in the person's Drive, found in one go: how many there are, which
 * are already in the Library, and the rest ticked, ready to bring over with one press. Like a
 * migration screen: look through it all, untick what you do not want, bring the rest.
 * Each row has Drive's picture of the video, which opens it to watch; recordings someone
 * shared say who.
 */
export function MeetPastRecordings({ organizationId }: { organizationId: string }) {
  const scan = useAction(api.integrations.googleMeet.pastRecordings);
  const bringIn = useAction(api.integrations.googleMeet.bringIn);
  const [busy, setBusy] = useState<"scan" | "bring" | null>(null);
  const [past, setPast] = useState<Past[] | null>(null);
  const [complete, setComplete] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [whose, setWhose] = useState<Whose>("all");
  const [openYears, setOpenYears] = useState<Set<number>>(new Set());
  const [watching, setWatching] = useState<Past | null>(null);

  const all = useMemo(() => past ?? [], [past]);
  const fresh = all.filter((one) => one.standing === "new");
  const pickedCount = fresh.filter((one) => picked.has(one.driveFileId)).length;
  const words = search.trim().toLowerCase();
  const filtering = words !== "" || whose !== "all";
  const shown = useMemo(() => all.filter((one) => matches(one, whose, words)), [all, whose, words]);
  const shownFresh = shown.filter((one) => one.standing === "new");
  const shownPicked = shownFresh.filter((one) => picked.has(one.driveFileId)).length;
  const groups = byYear(shown);
  const isOpen = (year: number) => filtering || openYears.has(year);

  const pictures = usePictures(
    organizationId,
    groups
      .filter(([year]) => isOpen(year))
      .flatMap(([, list]) => list.map((one) => one.driveFileId))
      .join(","),
  );

  async function find() {
    setBusy("scan");
    try {
      const found = await scan({ organizationId });
      setPast(found.recordings);
      setComplete(found.complete);
      // Everything not in yet is ticked, so one press brings it all over; very short
      // recordings are left out, as they are nearly always false starts.
      setPicked(
        new Set(
          found.recordings
            .filter((one) => one.standing === "new" && !isShort(one))
            .map((one) => one.driveFileId),
        ),
      );
      const newest = found.recordings[0];
      setOpenYears((before) =>
        before.size > 0 || !newest ? before : new Set([new Date(newest.startTime).getFullYear()]),
      );
    } catch (caught) {
      toast.error(errorMessage(caught, "Google could not be asked. Try again."));
    } finally {
      setBusy(null);
    }
  }

  const setMany = (ids: string[], on: boolean) => setPicked((before) => withMany(before, ids, on));
  const toggleYear = (year: number) =>
    setOpenYears((before) => {
      const next = new Set(before);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });

  async function bring() {
    const ids = fresh.filter((one) => picked.has(one.driveFileId)).map((one) => one.driveFileId);
    setBusy("bring");
    try {
      toast.success(broughtWords(await bringIn({ organizationId, driveFileIds: ids })));
      // Fresh from Google and the dashboard: what came in, and what was there already.
      await find();
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Try again."));
      setBusy(null);
    }
  }

  const found = past !== null && past.length > 0;
  return (
    <section className="flex flex-col gap-4" aria-label="Past Recordings">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium">Past Recordings</p>
          <p className="text-muted-foreground text-sm">{pastSummary(past, complete)}</p>
        </div>
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={find}>
          {busy === "scan" ? "Looking through Drive" : past ? "Look Again" : "Find Recordings"}
        </Button>
      </div>

      {found && (
        <PastFilters
          search={search}
          onSearch={setSearch}
          whose={whose}
          onWhose={setWhose}
          showWhose={all.some((one) => one.sharedBy)}
        />
      )}

      {fresh.length > 0 && (
        <PickBar
          shown={shownFresh.map((one) => one.driveFileId)}
          shownPicked={shownPicked}
          picked={pickedCount}
          total={fresh.length}
          filtering={filtering}
          busy={busy}
          onPick={setMany}
          onBring={bring}
        />
      )}

      {fresh.some(isShort) && (
        <p className="text-muted-foreground -mt-2 text-xs">
          Recordings under {SHORT_MINUTES} minutes start unticked, as they are usually false starts.
        </p>
      )}

      {found && shown.length === 0 && (
        <p className="text-muted-foreground text-sm">No recordings match.</p>
      )}

      {groups.map(([year, list]) => (
        <YearGroup
          key={year}
          year={year}
          list={list}
          open={isOpen(year)}
          filtering={filtering}
          picked={picked}
          pictures={pictures}
          onToggle={() => toggleYear(year)}
          onPick={setMany}
          onWatch={setWatching}
        />
      ))}

      <WatchRecording watching={watching} onClose={() => setWatching(null)} />
    </section>
  );
}
