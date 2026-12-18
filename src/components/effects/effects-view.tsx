"use client";

import { api } from "@convex/_generated/api";
import { KIND_LABELS, LIBRARY_TABS, searchEntries, type StyleEntry } from "@takewon/style-library";
import { useQuery } from "convex/react";
import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";

import {
  EMPTY_TAB,
  entryHref,
  OWNER_FILTERS,
  type OwnerFilter,
  ownerMatches,
  ownerWord,
} from "./effects";
import { TeamEditStyle, useTeamEditStyleId } from "./team-edit-style";

function EntryCard({
  entry,
  clients,
  isDefault,
}: {
  entry: StyleEntry;
  clients: Record<string, string>;
  isDefault: boolean;
}) {
  const owner = ownerWord(entry, clients);
  return (
    <li data-entry={entry.id}>
      <Link
        href={entryHref(entry.id)}
        transitionTypes={["nav-forward"]}
        className="hover:bg-muted focus-visible:ring-ring/50 flex h-full flex-col gap-1.5 rounded-xl bg-surface p-4 outline-none transition-colors focus-visible:ring-3"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-base font-medium">{entry.name}</span>
          {entry.owner.level !== "builtin" && (
            <span className="text-muted-foreground shrink-0 text-xs">{owner}</span>
          )}
        </span>
        <span className="text-muted-foreground text-xs">
          {entry.status === "draft" ? "Waiting for approval" : KIND_LABELS[entry.kind]}
          {isDefault && " · Your team's default"}
        </span>
        <span className="text-muted-foreground line-clamp-2 text-sm">{entry.summary}</span>
      </Link>
    </li>
  );
}

/**
 * Every effect, style and kit the team can put on a video: Takewon's own, and the ones
 * its people, the team and its clients made. One tab per kind, searchable.
 */
export function EffectsView() {
  const team = useActiveTeam();
  const library = useQuery(api.style.styleLibrary.list, { organizationId: team.id });
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const tab = LIBRARY_TABS.find((one) => one.id === params.get("tab")) ?? LIBRARY_TABS[0]!;
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState<OwnerFilter>("all");
  const defaultStyle = useTeamEditStyleId();

  const entries = useMemo(() => library?.entries ?? [], [library]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        LIBRARY_TABS.map((one) => [
          one.id,
          entries.filter((entry) => one.kinds.includes(entry.kind)).length,
        ]),
      ),
    [entries],
  );
  const shown = useMemo(
    () =>
      searchEntries(
        entries.filter((entry) => tab.kinds.includes(entry.kind) && ownerMatches(entry, owner)),
        { query, drafts: true },
      ),
    [entries, tab, owner, query],
  );

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Effects</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          Everything you can put on a video: motion graphics, transitions and camera moves, caption
          looks, colour looks, sounds, edit styles and kits. takewon&apos;s own are here for every
          team; the ones you, your team and your clients make sit beside them.
        </p>
      </div>

      <Tabs
        value={tab.id}
        onValueChange={(next) =>
          router.replace(next === LIBRARY_TABS[0]!.id ? pathname : `${pathname}?tab=${next}`, {
            scroll: false,
          })
        }
      >
        <TabsList
          variant="line"
          aria-label="Kinds of effect"
          className="-ml-3 w-[calc(100%+0.75rem)] justify-start overflow-x-auto"
        >
          {LIBRARY_TABS.map((one) => (
            <TabsTrigger key={one.id} value={one.id} className="flex-none">
              {one.label}
              {library !== undefined && (
                <span className="text-muted-foreground ml-1.5 text-xs tabular-nums">
                  {counts[one.id]}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <InputGroup className="bg-surface h-10 rounded-xl border-transparent lg:max-w-md">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, use or tag"
            aria-label="Search effects"
          />
        </InputGroup>
        <Segmented
          aria-label="Whose"
          className="lg:w-80"
          value={owner}
          onValueChange={setOwner}
          options={OWNER_FILTERS}
        />
      </div>

      {tab.id === "edit-styles" && library !== undefined && (
        <TeamEditStyle styles={entries.filter((entry) => entry.kind === "edit_style")} />
      )}

      {library === undefined ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground max-w-prose rounded-xl bg-surface px-4 py-3 text-sm">
          {query || owner !== "all"
            ? "Nothing here matches. Try other words, or show everyone's."
            : (EMPTY_TAB[tab.id] ?? "Nothing here yet.")}
        </p>
      ) : (
        <ul className="reveal grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label={tab.label}>
          {shown.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              clients={library.clients}
              isDefault={entry.id === defaultStyle}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
