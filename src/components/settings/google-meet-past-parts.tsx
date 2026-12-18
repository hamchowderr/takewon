"use client";

import { ChevronRight, ExternalLink, Search, Video } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBytes } from "@/lib/catalog";
import { when } from "./meeting-recordings";

type Standing = "new" | "brought" | "duplicate";

export type Past = {
  driveFileId: string;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  standing: Standing;
  sharedBy: string | null;
};

export type Whose = "all" | "mine" | "shared";

const STANDING_TEXT = { brought: "Brought in", duplicate: "Already in the Library" } as const;

/** Recordings shorter than this start unticked: they are nearly always false starts. */
export const SHORT_MINUTES = 5;

/** A recording's file in Google Drive; add "/view" to open it, "/preview" to play it here. */
function driveFile(id: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(id)}`;
}

/** How many pictures are asked for at once. */
export const PICTURES_AT_ONCE = 24;

export function plural(count: number, one: string) {
  return `${count.toLocaleString()} ${one}${count === 1 ? "" : "s"}`;
}

export function isShort(one: Past) {
  return one.minutes !== null && one.minutes < SHORT_MINUTES;
}

/** The recordings grouped by the year they took place, newest year first. */
export function byYear(list: Past[]): [number, Past[]][] {
  const groups = new Map<number, Past[]>();
  for (const one of list) {
    const year = new Date(one.startTime).getFullYear();
    groups.set(year, [...(groups.get(year) ?? []), one]);
  }
  return [...groups.entries()];
}

/** A checkbox for a group: ticked, empty or part-way. */
export function groupTick(picked: number, total: number): boolean | "indeterminate" {
  if (total === 0 || picked === 0) return false;
  return picked === total ? true : "indeterminate";
}

/** The line under Past Recordings: what was found, and what is not in yet. */
export function pastSummary(past: Past[] | null, complete: boolean): string {
  if (past === null) {
    return "Finds every Meet recording in your Drive, however old, so you can bring them over at once. Ones already in the Library are skipped.";
  }
  if (past.length === 0) return "No Meet recordings in your Drive.";
  const shared = past.filter((one) => one.sharedBy).length;
  const fresh = past.filter((one) => one.standing === "new").length;
  return `${plural(past.length, "recording")} in your Drive${
    shared ? `, ${shared.toLocaleString()} shared with you` : ""
  }. ${
    fresh === 0
      ? "All of them are in the Library."
      : `${fresh.toLocaleString()} not in the Library yet.`
  }${complete ? "" : " Showing the newest 2,000."}`;
}

export function PastFilters({
  search,
  onSearch,
  whose,
  onWhose,
  showWhose,
}: {
  search: string;
  onSearch: (search: string) => void;
  whose: Whose;
  onWhose: (whose: Whose) => void;
  showWhose: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-48 flex-1">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <Input
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search recordings"
          aria-label="Search Recordings"
          className="pl-8"
        />
      </div>
      {showWhose && (
        <Tabs value={whose} onValueChange={(value) => onWhose(value as Whose)}>
          <TabsList aria-label="Whose Recordings">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="mine">Yours</TabsTrigger>
            <TabsTrigger value="shared">Shared With You</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
    </div>
  );
}

function RecordingRow({
  meeting,
  picture,
  picked,
  onPick,
  onWatch,
}: {
  meeting: Past;
  picture: string | null | undefined;
  picked: boolean;
  onPick: (on: boolean) => void;
  onWatch: () => void;
}) {
  const said = `${meeting.topic}, ${when(meeting.startTime)}`;
  return (
    <li className="flex items-center gap-3">
      {meeting.standing === "new" ? (
        <Checkbox
          checked={picked}
          onCheckedChange={(on) => onPick(on === true)}
          aria-label={`Pick ${said}`}
        />
      ) : (
        <span className="size-4 shrink-0" />
      )}
      <button
        type="button"
        className="bg-muted focus-visible:ring-ring/50 relative flex aspect-video w-16 shrink-0 items-center justify-center overflow-hidden rounded-md outline-none focus-visible:ring-3"
        aria-label={`Watch ${said}`}
        onClick={onWatch}
      >
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data address from Drive
          <img src={picture} alt="" className="size-full object-cover" />
        ) : (
          <Video className="text-muted-foreground size-4" />
        )}
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          {meeting.sharedBy && (
            <Badge variant="secondary" className="shrink-0">
              Shared With You
            </Badge>
          )}
          <span className="truncate font-medium">{meeting.topic}</span>
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {when(meeting.startTime)}
          {meeting.minutes ? ` · ${meeting.minutes} min` : ""}
          {meeting.size ? ` · ${formatBytes(meeting.size)}` : ""}
          {meeting.sharedBy ? ` · from ${meeting.sharedBy}` : ""}
        </span>
      </span>
      {meeting.standing !== "new" && (
        <span className="text-muted-foreground shrink-0">{STANDING_TEXT[meeting.standing]}</span>
      )}
      <a
        href={`${driveFile(meeting.driveFileId)}/view`}
        target="_blank"
        rel="noreferrer"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 rounded-md p-1 outline-none focus-visible:ring-3"
        aria-label={`Open ${said}, in Google Drive`}
        title="Open in Google Drive"
      >
        <ExternalLink className="size-4" />
      </a>
    </li>
  );
}

export function YearGroup({
  year,
  list,
  open,
  filtering,
  picked,
  pictures,
  onToggle,
  onPick,
  onWatch,
}: {
  year: number;
  list: Past[];
  open: boolean;
  filtering: boolean;
  picked: Set<string>;
  pictures: Map<string, string | null>;
  onToggle: () => void;
  onPick: (ids: string[], on: boolean) => void;
  onWatch: (meeting: Past) => void;
}) {
  const yearFresh = list.filter((one) => one.standing === "new");
  const yearPicked = yearFresh.filter((one) => picked.has(one.driveFileId)).length;
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={String(year)}>
      <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
        {yearFresh.length > 0 ? (
          <Checkbox
            checked={groupTick(yearPicked, yearFresh.length)}
            onCheckedChange={(on) =>
              onPick(
                yearFresh.map((one) => one.driveFileId),
                on === true,
              )
            }
            aria-label={`Pick every ${year} recording not in the Library`}
          />
        ) : (
          <span className="size-4 shrink-0" />
        )}
        <button
          type="button"
          className="hover:text-foreground flex items-center gap-1 outline-none focus-visible:underline"
          aria-expanded={open}
          onClick={onToggle}
          disabled={filtering}
        >
          <span>
            {year} · {plural(list.length, "recording")}
            {!open && yearFresh.length > 0 ? ` · ${yearPicked.toLocaleString()} picked` : ""}
          </span>
          {!filtering && (
            <ChevronRight
              className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
          )}
        </button>
      </div>
      {open && (
        <ul className="flex flex-col gap-1.5 text-sm">
          {list.map((meeting) => (
            <RecordingRow
              key={meeting.driveFileId}
              meeting={meeting}
              picture={pictures.get(meeting.driveFileId)}
              picked={picked.has(meeting.driveFileId)}
              onPick={(on) => onPick([meeting.driveFileId], on)}
              onWatch={() => onWatch(meeting)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function WatchRecording({
  watching,
  onClose,
}: {
  watching: Past | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={watching !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">{watching?.topic}</DialogTitle>
          <DialogDescription>
            {watching ? when(watching.startTime) : ""}
            {watching?.sharedBy ? ` · shared by ${watching.sharedBy}` : ""}. Plays from your Google
            Drive.{" "}
            {watching && (
              <a
                href={`${driveFile(watching.driveFileId)}/view`}
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline underline-offset-4"
              >
                Open in Google Drive
              </a>
            )}
          </DialogDescription>
        </DialogHeader>
        {watching && (
          <iframe
            src={`${driveFile(watching.driveFileId)}/preview`}
            title={`${watching.topic} recording`}
            allow="autoplay; fullscreen"
            className="bg-muted aspect-video w-full rounded-lg"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Pick every recording not in yet, and bring the picked ones over. */
export function PickBar({
  shown,
  shownPicked,
  picked,
  total,
  filtering,
  busy,
  onPick,
  onBring,
}: {
  shown: string[];
  shownPicked: number;
  picked: number;
  total: number;
  filtering: boolean;
  busy: "scan" | "bring" | null;
  onPick: (ids: string[], on: boolean) => void;
  onBring: () => void;
}) {
  return (
    <div className="bg-muted/50 flex items-center justify-between gap-3 rounded-lg px-3 py-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={groupTick(shownPicked, shown.length)}
          disabled={shown.length === 0}
          onCheckedChange={(on) => onPick(shown, on === true)}
          aria-label={
            filtering
              ? "Pick every recording shown that is not in the Library"
              : "Pick every recording not in the Library"
          }
        />
        {picked === total
          ? `All ${total.toLocaleString()} picked`
          : `${picked.toLocaleString()} of ${total.toLocaleString()} picked`}
      </label>
      <Button size="sm" disabled={busy !== null || picked === 0} onClick={onBring}>
        {busy === "bring" ? "Bringing over" : `Bring over ${plural(picked, "recording")}`}
      </Button>
    </div>
  );
}
