"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { formatMoment } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";

import { OnThisUpload } from "@/components/uploads/on-this-upload";
import { NeedsToolkit } from "@/components/uploads/needs-toolkit";
import { UploadFrame } from "@/components/uploads/upload-media";
import {
  ComingIn,
  UploadButtons,
  UploadDropArea,
  UploadInput,
  useUploader,
} from "@/components/uploads/uploader";
import { SiteSignInsFromAddress } from "@/components/uploads/site-sign-ins";

import { StartPageTour } from "@/components/tours/page-tour";

import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MadeFiles } from "@/components/files/made-files";
import { PlatformTag } from "@/components/platform-tag";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";
import { usePhone } from "@/hooks/use-narrow";
import { cn } from "@/lib/utils";

import { KIND_LABELS, ShortId, sourceLabel, StarRating, useLibraryLinks } from "./library-media";

import { StoredElsewhere } from "./stored-elsewhere";
import { useRenameItem } from "./use-rename-item";
import { type Hit, SearchResults, Tags } from "./library-search";
import {
  COLUMNS,
  type Column,
  columnChoice,
  ColumnsMenu,
  type Item,
  layoutChoice,
  LayoutSwitch,
  LibraryFilterBar,
  NothingFiltered,
  useLibraryFilters,
} from "./library-filters";

function lengthOf(seconds: number | null): string {
  return seconds === null ? "" : formatMoment(seconds);
}

const added = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** A title that turns into a text box when clicked, and saves when left. */
function InlineTitle({ item }: { item: Item }) {
  const { editing, setEditing, field } = useRenameItem(item._id, item.title);
  if (editing !== null) {
    return (
      <input
        autoFocus
        {...field}
        aria-label={`Name of ${item.shortId}`}
        className="focus-visible:ring-ring/50 bg-background w-full min-w-40 rounded-md px-1.5 py-0.5 text-sm outline-none focus-visible:ring-2"
      />
    );
  }
  return (
    <button
      type="button"
      className="hover:bg-muted max-w-full truncate rounded-md px-1.5 py-0.5 text-left text-sm font-medium"
      onClick={() => setEditing(item.title)}
      aria-label={`Rename ${item.shortId} ${item.title}`}
    >
      {item.title}
    </button>
  );
}

/** Says a file is in an open review, beside its name. */
function InReview() {
  return (
    <span className="bg-primary/10 text-primary shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium">
      In review
    </span>
  );
}

function SearchableNote({ state }: { state: Item["searchable"] }) {
  const text = { no: "Not yet", working: "Working…", ready: "Yes", failed: "Failed" }[state];
  return (
    <span
      className={cn("text-xs", state === "failed" ? "text-destructive" : "text-muted-foreground")}
    >
      {text}
    </span>
  );
}

function ItemList({
  items,
  links,
  columns,
}: {
  items: Item[];
  links: Map<Id<"libraryItems">, string>;
  // Only the columns that apply to this team: Client is left out until it has clients.
  columns: Column[];
}) {
  const router = useRouter();
  const setRating = useMutation(api.library.library.setRating);
  const on = (column: Column) => columns.includes(column);
  return (
    <div className="-my-2 overflow-x-auto">
      <Table rows="spaced">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-24">
              <span className="sr-only">Preview</span>
            </TableHead>
            {on("id") && <TableHead className="w-16">ID</TableHead>}
            <TableHead>Name</TableHead>
            {on("client") && <TableHead>Client</TableHead>}
            {on("kind") && <TableHead>Kind</TableHead>}
            {on("source") && <TableHead>Source</TableHead>}
            {on("from") && <TableHead>Made from</TableHead>}
            {on("length") && <TableHead className="text-right">Length</TableHead>}
            {on("tags") && <TableHead>Tags</TableHead>}
            {on("stars") && <TableHead>Stars</TableHead>}
            {on("searchable") && <TableHead>Searchable</TableHead>}
            {on("added") && <TableHead className="text-right">Added</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item._id} data-testid="library-row">
              <TableCell>
                <button
                  type="button"
                  className="block w-20 overflow-hidden rounded-md"
                  aria-label={`Open ${item.shortId} ${item.title}`}
                  onClick={() => router.push(`/library/${item._id}`)}
                >
                  <UploadFrame
                    kind={item.kind}
                    url={links.get(item._id)}
                    className="[&_svg]:size-4"
                  />
                </button>
              </TableCell>
              {on("id") && (
                <TableCell>
                  <ShortId id={item.shortId} />
                </TableCell>
              )}
              <TableCell className="max-w-72">
                <div className="flex min-w-0 items-center gap-2">
                  <InlineTitle item={item} />
                  {item.inReview && <InReview />}
                  <StoredElsewhere where={item.storedElsewhere} />
                  {item.platform && <PlatformTag platform={item.platform} />}
                </div>
              </TableCell>
              {on("client") && <TableCell className="text-sm">{item.client?.name ?? ""}</TableCell>}
              {on("kind") && <TableCell className="text-sm">{KIND_LABELS[item.kind]}</TableCell>}
              {on("source") && (
                <TableCell className="text-muted-foreground text-sm">{sourceLabel(item)}</TableCell>
              )}
              {on("from") && (
                <TableCell className="text-sm">
                  {item.parent ? (
                    <Link
                      href={`/library/${item.parent._id}`}
                      className="hover:underline"
                      title={item.parent.title}
                    >
                      {item.parent.shortId}
                    </Link>
                  ) : null}
                </TableCell>
              )}
              {on("length") && (
                <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                  {lengthOf(item.duration)}
                </TableCell>
              )}
              {on("tags") && (
                <TableCell>
                  <Tags tags={item.tags} />
                </TableCell>
              )}
              {on("stars") && (
                <TableCell>
                  <StarRating
                    value={item.rating}
                    label={`Stars for ${item.shortId}`}
                    onChange={(rating) => void setRating({ itemId: item._id, rating })}
                  />
                </TableCell>
              )}
              {on("searchable") && (
                <TableCell>
                  <SearchableNote state={item.searchable} />
                </TableCell>
              )}
              {on("added") && (
                <TableCell className="text-muted-foreground text-right text-sm tabular-nums">
                  {added.format(item._creationTime)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ItemTiles({ items, links }: { items: Item[]; links: Map<Id<"libraryItems">, string> }) {
  const [hovered, setHovered] = useState<Id<"libraryItems"> | null>(null);
  return (
    <ul className="reveal grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] sm:gap-x-5 sm:gap-y-6">
      {items.map((item) => (
        <li
          key={item._id}
          className="group flex flex-col gap-2"
          data-testid="library-tile"
          onPointerEnter={() => setHovered(item._id)}
          onPointerLeave={() => setHovered((current) => (current === item._id ? null : current))}
        >
          <Link
            href={`/library/${item._id}`}
            className="focus-visible:ring-ring/50 overflow-hidden rounded-xl outline-none focus-visible:ring-3"
            aria-label={`Open ${item.shortId} ${item.title}`}
          >
            <UploadFrame
              kind={item.kind}
              url={links.get(item._id)}
              hovering={hovered === item._id}
              className="transition-transform duration-300 ease-out group-hover:scale-[1.02]"
            />
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <ShortId id={item.shortId} />
            <span className="truncate text-sm font-medium">{item.title}</span>
            {item.inReview && <InReview />}
            <StoredElsewhere where={item.storedElsewhere} />
            {item.platform && <PlatformTag platform={item.platform} className="ml-auto" />}
          </div>
          <div className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
            <span className="truncate">
              {[
                item.client?.name ?? null,
                sourceLabel(item),
                item.parent ? `from ${item.parent.shortId}` : null,
                item.made > 0 ? `${item.made} made from it` : null,
                lengthOf(item.duration) || null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <StarRating value={item.rating} label={`Stars for ${item.shortId}`} />
          </div>
          <Tags tags={item.tags} />
        </li>
      ))}
    </ul>
  );
}

/** The tab that lists what automations and steps made, by run (?tab=made). */
const MADE_TAB = "made";
const LIBRARY_TABS = [
  { id: "all", label: "All Content" },
  { id: MADE_TAB, label: "Recently Made" },
] as const;

/** The page's title, what it holds, and the upload buttons. */
function LibraryHeader({
  uploader,
  dropArea,
}: {
  uploader: ReturnType<typeof useUploader>;
  dropArea: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      {/* At least 20rem of words, or the buttons move under them on a phone. */}
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
        <p className="text-muted-foreground text-sm">
          Your videos, sounds and pictures: what you upload and what your automations make, with
          transcripts and what was made from each. Each has a short ID, like C12, that you can use
          with the agent: &ldquo;caption C12&rdquo;.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <UploadButtons uploader={uploader} inDropArea={dropArea} />
        <Suspense fallback={null}>
          <SiteSignInsFromAddress />
        </Suspense>
      </div>
    </div>
  );
}

/** All Content and Recently Made, kept in the address. */
function LibraryTabs({ tab }: { tab: string }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <Tabs
      value={tab}
      onValueChange={(next) =>
        router.replace(next === MADE_TAB ? `${pathname}?tab=${MADE_TAB}` : pathname, {
          scroll: false,
        })
      }
    >
      <TabsList variant="line" aria-label="Library" className="-ml-3">
        {LIBRARY_TABS.map((item) => (
          <TabsTrigger
            key={item.id}
            value={item.id}
            className="focus-visible:text-foreground flex-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none focus-visible:after:opacity-100"
          >
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** The search box, and the line saying what can be searched. */
function SearchBox({ typed, onType }: { typed: string; onType: (typed: string) => void }) {
  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <InputGroup
          data-tour-step-id="tour-library-search"
          className="bg-surface h-10 rounded-xl border-transparent lg:max-w-xl"
        >
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={typed}
            onChange={(event) => onType(event.target.value)}
            placeholder="Search what was said, names, tags or an ID"
            aria-label="Search the library"
          />
        </InputGroup>
      </div>
      <p
        className="text-muted-foreground -mt-3 text-xs"
        data-tour-step-id="tour-library-searchable"
      >
        Every video and sound, uploaded or made by your automations, is transcribed once by itself,
        so you can search what was said. New videos are also looked at for B-Roll.
      </p>
    </>
  );
}

type Library = NonNullable<FunctionReturnType<typeof api.library.library.list>>;

/** The team's files with their filters, as tiles or a list. */
function LibraryShelf({
  library,
  filters,
  links,
}: {
  library: Library;
  filters: ReturnType<typeof useLibraryFilters>;
  links: Map<Id<"libraryItems">, string>;
}) {
  const { items } = filters;
  const chosenLayout = useSyncExternalStore(
    layoutChoice.watch,
    layoutChoice.read,
    layoutChoice.server,
  );
  // A phone always gets tiles, two across: a list's columns do not fit across one.
  const layout = usePhone() ? "tiles" : chosenLayout;
  const columns = useSyncExternalStore(columnChoice.watch, columnChoice.read, columnChoice.server);
  // Each team sees a Client column and filter only once it has clients.
  const columnsHere = COLUMNS.filter(([id]) => id !== "client" || library.clients.length > 0);
  const columnsOn = columns.filter((id) => columnsHere.some(([one]) => one === id));
  return (
    <section className="flex flex-col gap-4" aria-label="Your library">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LibraryFilterBar library={library} filters={filters} />
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-sm tabular-nums">
            {items.length === 1 ? "1 file" : `${items.length} files`}
          </span>
          {layout === "list" && <ColumnsMenu columnsHere={columnsHere} columns={columns} />}
          <LayoutSwitch layout={layout} />
        </div>
      </div>
      {items.length === 0 ? (
        <NothingFiltered filters={filters} />
      ) : (
        <div data-tour-step-id="tour-library-items">
          {layout === "tiles" ? (
            <ItemTiles items={items} links={links} />
          ) : (
            <ItemList items={items} links={links} columns={columnsOn} />
          )}
        </div>
      )}
    </section>
  );
}

/** What the All Content tab shows under the search: results, the files, or how to start. */
function LibraryBody({
  library,
  filters,
  text,
  hits,
  links,
  uploader,
  dropArea,
}: {
  library: Library | undefined;
  filters: ReturnType<typeof useLibraryFilters>;
  text: string;
  hits: Hit[] | undefined;
  links: Map<Id<"libraryItems">, string>;
  uploader: ReturnType<typeof useUploader>;
  dropArea: boolean;
}) {
  if (library === undefined) return <Skeleton className="h-48 rounded-xl" />;
  if (text) return <SearchResults text={text} hits={hits} links={links} />;
  if (library.items.length > 0)
    return <LibraryShelf library={library} filters={filters} links={links} />;
  if (uploader.storage === null) return <NeedsToolkit />;
  return dropArea ? <UploadDropArea uploader={uploader} /> : null;
}

export function LibraryView() {
  const team = useActiveTeam();
  const tab = useSearchParams().get("tab") === MADE_TAB ? MADE_TAB : "all";
  const library = useQuery(api.library.library.list, { organizationId: team.id });
  const fill = useMutation(api.library.library.fill);
  const [typed, setTyped] = useState("");
  const [text, setText] = useState("");
  // Files come in right here: the Upload button, a pasted link, or files dropped anywhere.
  const uploader = useUploader();

  // Searches once typing pauses, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setText(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  // Files the team had before the library are brought in the first time it is opened.
  const filled = library?.filled;
  useEffect(() => {
    if (filled === false) void fill({ organizationId: team.id }).catch(() => {});
  }, [filled, fill, team.id]);

  const hits = useQuery(
    api.library.library.search,
    text ? { organizationId: team.id, text } : "skip",
  );
  const filters = useLibraryFilters(library);
  const links = useLibraryLinks(team.id, text ? hits : filters.items);
  // An empty library shows one big drop area, which has its own Choose files and link field.
  const dropArea =
    library !== undefined &&
    !text &&
    library.items.length === 0 &&
    uploader.storage !== null &&
    uploader.going.length === 0;

  return (
    <div
      {...uploader.dropTarget}
      data-dragging={uploader.dragging}
      data-library-page
      className="data-[dragging=true]:outline-primary flex flex-col gap-4 rounded-xl outline-offset-8 data-[dragging=true]:outline-2 data-[dragging=true]:outline-dashed md:gap-6"
    >
      <StartPageTour tourId="library" ready={library !== undefined} />
      <UploadInput uploader={uploader} />
      <LibraryHeader uploader={uploader} dropArea={dropArea} />
      <LibraryTabs tab={tab} />
      {tab === MADE_TAB ? (
        <MadeFiles />
      ) : (
        <>
          <SearchBox typed={typed} onType={setTyped} />
          <ComingIn uploader={uploader} />
          {uploader.storage ? (
            <OnThisUpload
              organizationId={team.id}
              skipped={uploader.skipped}
              onSkippedChange={uploader.setSkipped}
              asMe={uploader.asMe}
              onAsMeChange={uploader.setAsMe}
              editStyle={uploader.editStyle}
              onEditStyleChange={uploader.setEditStyle}
            />
          ) : null}
          <LibraryBody
            library={library}
            filters={filters}
            text={text}
            hits={hits}
            links={links}
            uploader={uploader}
            dropArea={dropArea}
          />
        </>
      )}
    </div>
  );
}
