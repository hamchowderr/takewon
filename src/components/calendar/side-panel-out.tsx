"use client";

import { Skeleton } from "@/components/ui/skeleton";

import { dayAndTime } from "./dates";
import { PlatformMark, type Post } from "./entries";
import type { Panel } from "./side-panel-parts";

/** The posts marked posted, the latest first, each opening its details. */
export function WentOutList({
  posts,
  setPanel,
}: {
  posts: Post[] | undefined;
  setPanel: (panel: Panel) => void;
}) {
  if (posts === undefined) return <Skeleton className="h-24 w-full" />;
  if (posts.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Nothing marked posted yet. Once you post one yourself, open it here and mark it posted.
      </p>
    );
  }
  return (
    <ul aria-label="Posted" className="flex flex-col gap-1.5">
      {posts.map((post) => (
        <li key={post._id}>
          <button
            type="button"
            onClick={() => setPanel({ mode: "post", id: post._id })}
            className="bg-background focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm shadow-xs outline-none transition-shadow hover:shadow-sm focus-visible:ring-3"
          >
            <PlatformMark platform={post.platform} className="size-4" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{post.title}</span>
              <span className="text-muted-foreground truncate text-xs">
                {[post.postedAt !== null && dayAndTime(post.postedAt), post.client?.name]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
