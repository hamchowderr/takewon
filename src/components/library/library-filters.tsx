"use client";

import type { Id } from "@convex/_generated/dataModel";
import { Columns3, LayoutGrid, List } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SegmentedButton, SegmentedGroup } from "@/components/ui/segmented";

import { FROM_LABELS, type LibraryFrom, type LibraryKind } from "./library-media";

export type Item = {
  _id: Id<"libraryItems">;
  _creationTime: number;
  shortId: string;
  kind: LibraryKind;
  source: "upload" | "automation";
  title: string;
  tags: string[];
  rating: number | null;
  duration: number | null;
  automationName: string | null;
  platform?: string | null;
  parent: { _id: Id<"libraryItems">; shortId: string; title: string } | null;
  client: { _id: Id<"clients">; name: string } | null;
  made: number;
  searchable: "no" | "working" | "ready" | "failed";
  from: LibraryFrom | null;
  fromSite?: string | null;
  inReview: boolean;
  storedElsewhere?: "hosted" | "earlier" | null;
};

type Shown = "all" | "videos" | "clips" | "audio" | "images" | "other";

const SHOWN: [Shown, string][] = [
  ["all", "All"],
  ["videos", "Videos"],
  ["clips", "Clips"],
  ["audio", "Sound"],
  ["images", "Pictures"],
  ["other", "Other Files"],
];

function shows(item: Item, shown: Shown): boolean {
  switch (shown) {
    case "all":
      return true;
    case "videos":
      return item.kind === "video" && item.source === "upload";
    case "clips":
      return item.kind === "video" && item.source === "automation";
    case "audio":
      return item.kind === "audio";
    case "images":
      return item.kind === "image";
    case "other":
      return item.kind === "other";
  }
}

const TEAM_OWN = "team";

// Columns of the list, in order, and whether each shows until someone changes it.
export const COLUMNS = [
  ["id", "ID", true],
  ["client", "Client", true],
  ["kind", "Kind", false],
  ["source", "Source", true],
  ["from", "Made from", true],
  ["length", "Length", true],
  ["tags", "Tags", true],
  ["stars", "Stars", true],
  ["searchable", "Searchable", false],
  ["added", "Added", true],
] as const;
export type Column = (typeof COLUMNS)[number][0];

// The layout and columns are each viewer's own, kept in the browser where it allows.
function remembered<T>(key: string, fallback: T) {
  let chosen: T | null = null;
  const watchers = new Set<() => void>();
  let cache: { raw: string | null; value: T } | null = null;
  return {
    read(): T {
      if (chosen !== null) return chosen;
      try {
        const raw = window.localStorage.getItem(key);
        if (cache && cache.raw === raw) return cache.value;
        const value = raw === null ? fallback : (JSON.parse(raw) as T);
        cache = { raw, value };
        return value;
      } catch {
        return fallback;
      }
    },
    server: () => fallback,
    watch(onChange: () => void) {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
    choose(next: T) {
      chosen = next;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // A nicety; the page works without it.
      }
      watchers.forEach((onChange) => onChange());
    },
  };
}

export const layoutChoice = remembered<"tiles" | "list">("library-layout", "tiles");
export const columnChoice = remembered<Column[]>(
  "library-columns",
  COLUMNS.filter(([, , on]) => on).map(([id]) => id),
);

/** What the library page gets from the server that its filters need. */
type LibraryData = {
  items: Item[];
  tags: string[];
  clients: { _id: Id<"clients">; name: string }[];
};

/** The filters a person has chosen, and the files they leave. */
export function useLibraryFilters(library: LibraryData | undefined) {
  const [shown, setShown] = useState<Shown>("all");
  const [tag, setTag] = useState<string | null>(null);
  // A client's ID, TEAM_OWN for the team's own files, or null for every file.
  const [client, setClient] = useState<string | null>(null);
  // Where uploads came from (a FROM_LABELS key), or null for anywhere.
  const [from, setFrom] = useState<LibraryFrom | null>(null);
  const [reviewOnly, setReviewOnly] = useState(false);
  const all = library?.items;
  const items = useMemo(
    () =>
      (all ?? []).filter(
        (item) =>
          shows(item, shown) &&
          (tag === null || item.tags.includes(tag)) &&
          (client === null || (item.client?._id ?? TEAM_OWN) === client) &&
          (from === null || item.from === from) &&
          (!reviewOnly || item.inReview),
      ),
    [all, shown, tag, client, from, reviewOnly],
  );
  const clients = library?.clients ?? [];
  const chosenClient =
    client === TEAM_OWN ? "Your team" : clients.find((one) => one._id === client)?.name;
  return {
    items,
    shown,
    setShown,
    tag,
    setTag,
    client,
    setClient,
    chosenClient,
    from,
    setFrom,
    reviewOnly,
    setReviewOnly,
  };
}

type Filters = ReturnType<typeof useLibraryFilters>;

const CHIP =
  "choice-chip focus-visible:ring-ring/50 h-8 rounded-lg px-3 text-sm outline-none focus-visible:ring-3";

/** A filter with one choice at a time: picking the chosen one again goes back to any. */
function FilterMenu<T extends string>({
  name,
  any,
  value,
  shownAs,
  options,
  onChange,
  wide,
}: {
  name: string;
  any: string;
  value: T | null;
  shownAs: string | undefined;
  options: { value: T; label: string }[];
  onChange: (value: T | null) => void;
  wide?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant={value ? "secondary" : "ghost"}>
          {shownAs ? `${name}: ${shownAs}` : name}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={wide ? "max-h-80 overflow-y-auto" : undefined}>
        <DropdownMenuCheckboxItem checked={value === null} onCheckedChange={() => onChange(null)}>
          {any}
        </DropdownMenuCheckboxItem>
        {options.map((one) => (
          <DropdownMenuCheckboxItem
            key={one.value}
            checked={value === one.value}
            onCheckedChange={() => onChange(value === one.value ? null : one.value)}
          >
            {one.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The kind chips and the client, source, review and tag filters. */
export function LibraryFilterBar({ library, filters }: { library: LibraryData; filters: Filters }) {
  const { clients, tags } = library;
  // The places this team's uploads came from, in the order the filter lists them.
  const froms = (Object.keys(FROM_LABELS) as LibraryFrom[]).filter((one) =>
    library.items.some((item) => item.from === one),
  );
  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="group"
      aria-label="Show"
      data-tour-step-id="tour-library-filters"
    >
      {SHOWN.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={filters.shown === value}
          onClick={() => filters.setShown(value)}
          className={CHIP}
        >
          {label}
        </button>
      ))}
      {clients.length > 0 && (
        <FilterMenu
          name="Client"
          any="Any client"
          value={filters.client}
          shownAs={filters.chosenClient}
          options={[
            { value: TEAM_OWN, label: "Your team" },
            ...clients.map((one) => ({ value: one._id as string, label: one.name })),
          ]}
          onChange={filters.setClient}
          wide
        />
      )}
      {froms.length > 1 && (
        <FilterMenu
          name="From"
          any="Anywhere"
          value={filters.from}
          shownAs={filters.from ? FROM_LABELS[filters.from] : undefined}
          options={froms.map((one) => ({ value: one, label: FROM_LABELS[one] }))}
          onChange={filters.setFrom}
        />
      )}
      {(filters.reviewOnly || library.items.some((item) => item.inReview)) && (
        <button
          type="button"
          aria-pressed={filters.reviewOnly}
          onClick={() => filters.setReviewOnly(!filters.reviewOnly)}
          className={CHIP}
        >
          In review
        </button>
      )}
      {tags.length > 0 && (
        <FilterMenu
          name="Tag"
          any="Any tag"
          value={filters.tag}
          shownAs={filters.tag ?? undefined}
          options={tags.map((one) => ({ value: one, label: one }))}
          onChange={filters.setTag}
          wide
        />
      )}
    </div>
  );
}

/** Which columns the list shows. */
export function ColumnsMenu({
  columnsHere,
  columns,
}: {
  columnsHere: (typeof COLUMNS)[number][];
  columns: Column[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost">
          <Columns3 />
          Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Show columns</DropdownMenuLabel>
        {columnsHere.map(([id, label]) => (
          <DropdownMenuCheckboxItem
            key={id}
            checked={columns.includes(id)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(on) =>
              columnChoice.choose(
                COLUMNS.map(([one]) => one).filter((one) =>
                  one === id ? on : columns.includes(one),
                ),
              )
            }
          >
            {label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const LAYOUTS = [
  ["tiles", LayoutGrid, "Tiles"],
  ["list", List, "List"],
] as const;

/** Tiles or a list. */
export function LayoutSwitch({ layout }: { layout: "tiles" | "list" }) {
  return (
    <SegmentedGroup aria-label="Show as" className="max-sm:hidden">
      {LAYOUTS.map(([value, Icon, label]) => (
        <SegmentedButton
          key={value}
          pressed={layout === value}
          onClick={() => layoutChoice.choose(value)}
        >
          <Icon />
          {label}
        </SegmentedButton>
      ))}
    </SegmentedGroup>
  );
}

/** What the page says when the filters leave nothing. */
export function NothingFiltered({ filters }: { filters: Filters }) {
  const { tag, client, chosenClient } = filters;
  const forWhom =
    client === TEAM_OWN ? " for your team" : chosenClient ? ` for ${chosenClient}` : "";
  return (
    <p className="text-muted-foreground py-10 text-center text-sm">
      No files of this kind{tag ? ` tagged ${tag}` : ""}
      {forWhom}.
    </p>
  );
}
