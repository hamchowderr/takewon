"use client";

import type { Id } from "@convex/_generated/dataModel";
import { formatMoment } from "@takewon/automation-core";
import Link from "next/link";

import { UploadFrame } from "@/components/uploads/upload-media";
import { Skeleton } from "@/components/ui/skeleton";

import { type Item } from "./library-filters";
import { ShortId, sourceLabel } from "./library-media";

export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span key={tag} className="bg-muted rounded-md px-1.5 py-0.5 text-xs">
          {tag}
        </span>
      ))}
    </span>
  );
}

export type Hit = Item & { moments: { start: number; text: string }[] };

/** Search results: each file, and under it the moments it was said, to jump straight to. */
export function SearchResults({
  text,
  hits,
  links,
}: {
  text: string;
  hits: Hit[] | undefined;
  links: Map<Id<"libraryItems">, string>;
}) {
  if (hits === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (hits.length === 0) {
    return (
      <p className="text-muted-foreground py-10 text-center text-sm">
        Nothing matches &ldquo;{text}&rdquo;. Only files made searchable are searched for what was
        said in them.
      </p>
    );
  }
  const query = encodeURIComponent(text);
  return (
    <ul className="flex flex-col gap-3" aria-label="Search results">
      {hits.map((hit) => (
        <li
          key={hit._id}
          className="bg-surface flex flex-col gap-4 rounded-xl p-4 sm:flex-row"
          data-testid="library-hit"
        >
          <Link
            href={`/library/${hit._id}?q=${query}`}
            className="w-full shrink-0 overflow-hidden rounded-lg sm:w-48"
            aria-label={`Open ${hit.shortId} ${hit.title}`}
          >
            <UploadFrame kind={hit.kind} url={links.get(hit._id)} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <ShortId id={hit.shortId} />
              <Link
                href={`/library/${hit._id}?q=${query}`}
                className="truncate text-sm font-medium hover:underline"
              >
                {hit.title}
              </Link>
            </div>
            <p className="text-muted-foreground text-xs">
              {[sourceLabel(hit), hit.parent ? `from ${hit.parent.shortId}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {hit.moments.length > 0 && (
              <ul className="flex flex-col gap-1">
                {hit.moments.map((moment) => (
                  <li key={moment.start}>
                    <Link
                      href={`/library/${hit._id}?t=${Math.floor(moment.start)}&q=${query}`}
                      className="hover:bg-muted flex gap-3 rounded-md px-2 py-1.5 text-sm"
                    >
                      <span className="text-primary shrink-0 font-medium tabular-nums">
                        {formatMoment(moment.start)}
                      </span>
                      <span className="text-muted-foreground">{moment.text}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Tags tags={hit.tags} />
          </div>
        </li>
      ))}
    </ul>
  );
}
