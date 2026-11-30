"use client";

import type { Id } from "@convex/_generated/dataModel";
import { Download } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

import { ShortId } from "./library-media";

export type ThumbnailFile = {
  _id: Id<"libraryItems">;
  shortId: string;
  title: string;
  thumbnail: { platform: string; version: number } | null;
};

/** A file's thumbnails by version, each version's platforms in the order they were made. */
export function thumbnailVersions<T extends ThumbnailFile>(
  files: T[],
): { version: number; files: T[] }[] {
  const byVersion = new Map<number, T[]>();
  for (const file of files) {
    if (!file.thumbnail) continue;
    const list = byVersion.get(file.thumbnail.version) ?? [];
    // A PNG kept beside the JPEG has the same platform and version; show the first.
    if (!list.some((one) => one.thumbnail!.platform === file.thumbnail!.platform)) list.push(file);
    byVersion.set(file.thumbnail.version, list);
  }
  return [...byVersion.entries()]
    .sort(([a], [b]) => a - b)
    .map(([version, list]) => ({ version, files: list }));
}

/**
 * The thumbnails made from a video, a row per version so the versions can be compared,
 * each sized for its platform.
 */
export function Thumbnails({
  files,
  links,
}: {
  files: ThumbnailFile[];
  links: Map<string, string>;
}) {
  const versions = thumbnailVersions(files);
  return (
    <section aria-label="Thumbnails" className="flex flex-col gap-6">
      {versions.map(({ version, files: shown }) => (
        <div key={version} className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">Version {version}</h3>
          <ul className="grid grid-cols-2 items-end gap-x-3 gap-y-4">
            {shown.map((file) => {
              const url = links.get(file._id);
              return (
                <li key={file._id} className="flex min-w-0 flex-col gap-2">
                  <Link
                    href={`/library/${file._id}`}
                    className="bg-muted overflow-hidden rounded-lg"
                    aria-label={`Open the ${file.thumbnail!.platform} thumbnail, version ${version}`}
                  >
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a signed link to the team's own storage
                      <img src={url} alt={file.title} className="block h-auto w-full" />
                    ) : (
                      <div className="aspect-video" />
                    )}
                  </Link>
                  <div className="flex min-w-0 items-center gap-2">
                    <ShortId id={file.shortId} />
                    <span className="truncate text-sm">{file.thumbnail!.platform}</span>
                    {url && (
                      <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        className="ml-auto size-7 shrink-0"
                      >
                        <a
                          href={url}
                          download
                          aria-label={`Download the ${file.thumbnail!.platform} thumbnail, version ${version}`}
                        >
                          <Download />
                        </a>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
