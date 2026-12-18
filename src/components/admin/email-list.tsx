"use client";

import { Search } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The parts of an admin list of people by email (Subscribers, Beta Testers): a count for
 * each status, search with a filter, and the list that loads 50 more at a time.
 */

export function StatusCounts<S extends string>({
  statuses,
  counts,
}: {
  statuses: Record<S, { label: string }>;
  counts: Record<S, number> | undefined;
}) {
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-3">
      {(Object.keys(statuses) as S[]).map((key) => (
        <div key={key} className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground text-sm">{statuses[key].label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">
            {counts ? counts[key].toLocaleString() : "–"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function SearchAndFilter<F extends string>({
  search,
  onSearch,
  filter,
  onFilter,
  options,
  children,
}: {
  search: string;
  onSearch: (value: string) => void;
  filter: F;
  onFilter: (value: F) => void;
  options: { value: F; label: string }[];
  /** More actions at the end of the bar. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="relative sm:w-80">
        <Search
          aria-hidden="true"
          className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          aria-label="Search by email"
          placeholder="Search by email"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          className="pl-9"
        />
      </div>
      <Segmented
        aria-label="Show"
        value={filter}
        onValueChange={onFilter}
        options={options}
        className="sm:max-w-md"
      />
      {children}
    </div>
  );
}

/** The list once it loads: what to say when it is empty, and "Show more" while there is. */
export function PagedList({
  status,
  empty,
  onMore,
  children,
}: {
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  empty: string | null;
  onMore: () => void;
  children: ReactNode;
}) {
  if (status === "LoadingFirstPage") return <Skeleton className="h-48 rounded-xl" />;
  if (empty !== null) {
    return <p className="bg-surface text-muted-foreground rounded-xl p-6 text-sm">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {children}
      {status === "CanLoadMore" && (
        <Button variant="outline" size="sm" className="self-start" onClick={onMore}>
          Show more
        </Button>
      )}
    </div>
  );
}
