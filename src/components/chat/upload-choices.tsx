'use client';

import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { useAction, useQuery } from 'convex/react';
import { CheckIcon } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';

import { UploadFrame } from '@/components/uploads/upload-media';
import { formatDuration } from '@/lib/catalog';
import { TeamContext } from '@/lib/team-context';
import { cn } from '@/lib/utils';

/**
 * When the agent asks which of the team's files to use, its choices are the files' names.
 * A question whose every choice is one of the team's uploads shows each as the file
 * itself, the way the Uploads page does: a video's opening frame (it plays without sound
 * while the pointer is on it), a picture, or what kind of file it is.
 */

export type UploadChoice = {
  id: Id<'uploads'>;
  kind: 'video' | 'audio' | 'image' | 'other';
  seconds: number | null;
  url: string | undefined;
};

function kindOf(contentType: string): UploadChoice['kind'] {
  const kind = contentType.split('/')[0];
  return kind === 'video' || kind === 'audio' || kind === 'image' ? kind : 'other';
}

/**
 * The team's uploads behind a question's choices, by choice. Null when the question is
 * not about files (a choice names no upload), outside a team, or while still looking.
 */
export function useUploadChoices(labels: string[]): Map<string, UploadChoice> | null {
  const team = useContext(TeamContext);
  const uploads = useQuery(
    api.library.storage.listUploads,
    team && labels.length > 0 ? { organizationId: team.id } : 'skip',
  );
  const previewLinks = useAction(api.library.storage.previewLinks);

  const matched = useMemo(() => {
    if (!uploads) return null;
    const byName = new Map<string, (typeof uploads)[number]>();
    // Newest first, so a name used twice means the newest file.
    for (const upload of uploads) {
      if (upload.status === 'ready' && !byName.has(upload.fileName)) {
        byName.set(upload.fileName, upload);
      }
    }
    const found = labels.map((label) => byName.get(label));
    if (found.some((upload) => !upload)) return null;
    return new Map(labels.map((label, index) => [label, found[index]!]));
  }, [uploads, labels]);

  const wanted = matched ? [...matched.values()].map((upload) => upload._id).join(',') : '';
  const [links, setLinks] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!team || !wanted) return;
    let live = true;
    previewLinks({ organizationId: team.id, uploadIds: wanted.split(',') as Id<'uploads'>[] })
      .then((found) => live && setLinks(new Map(found.map((l) => [l.uploadId, l.url]))))
      // Without links the tiles still show what kind of file each is.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [team, wanted, previewLinks]);

  return useMemo(() => {
    if (!matched) return null;
    return new Map(
      [...matched].map(([label, upload]) => [
        label,
        {
          id: upload._id,
          kind: kindOf(upload.contentType),
          // Only a video or a sound has a length worth showing.
          seconds:
            kindOf(upload.contentType) === 'video' || kindOf(upload.contentType) === 'audio'
              ? (upload.details?.duration ?? null)
              : null,
          url: links.get(upload._id),
        },
      ]),
    );
  }, [matched, links]);
}

/** One file to pick: the file itself, its length, and its name under it. */
export function UploadChoiceTile({
  label,
  file,
  picked,
  onClick,
  pressable,
}: {
  label: string;
  file: UploadChoice;
  picked: boolean;
  onClick: () => void;
  /** Several can be picked, so the tile stays pressed until clicked again. */
  pressable: boolean;
}) {
  const [hovering, setHovering] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={() => setHovering(true)}
      onPointerLeave={() => setHovering(false)}
      onFocus={() => setHovering(true)}
      onBlur={() => setHovering(false)}
      aria-label={label}
      {...(pressable ? { 'aria-pressed': picked } : {})}
      className={cn(
        'group flex min-w-0 flex-col gap-1.5 rounded-lg p-1 text-left transition-[background-color,scale] active:scale-[0.98]',
        picked ? 'bg-primary/10' : 'hover:bg-muted',
      )}
    >
      <span className="relative block">
        <UploadFrame
          kind={file.kind}
          url={file.url}
          hovering={hovering}
          className={cn('rounded-md', picked && 'ring-2 ring-primary')}
        />
        {file.seconds !== null && (
          <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 font-medium text-[11px] text-white tabular-nums">
            {formatDuration(file.seconds * 1000)}
          </span>
        )}
        {picked && (
          <span className="absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <CheckIcon className="size-3" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="truncate px-0.5 text-xs" title={label}>
        {label}
      </span>
    </button>
  );
}
