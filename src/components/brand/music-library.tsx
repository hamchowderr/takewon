"use client";

import { api } from "@convex/_generated/api";
import { readUploadRef } from "@takewon/automation-core";
import { useQuery } from "convex/react";
import { FileX, Music, Upload, X } from "lucide-react";
import { useRef } from "react";

import { UploadPicker } from "@/components/steps/step-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActiveTeam } from "@/lib/team-context";
import { useBrandUpload } from "@/lib/use-brand-upload";

type MusicTrack = { name: string; file: string };

/** A track's name to start with: its file name without the ending, kept apart from the rest. */
function trackName(fileName: string, taken: string[]): string {
  const base =
    fileName
      .replace(/\.[A-Za-z0-9]+$/, "")
      .replace(/[-_]+/g, " ")
      .trim()
      .slice(0, 50) || "Track";
  let name = base;
  for (let n = 2; taken.some((other) => other.toLowerCase() === name.toLowerCase()); n += 1) {
    name = `${base} ${n}`;
  }
  return name;
}

/**
 * A brand kit's music: tracks with a name each, uploaded here or picked from uploads. A
 * track whose upload was removed is kept and marked, so the rest still saves.
 */
export function MusicLibrary({
  music,
  onChange,
  canEdit,
}: {
  music: MusicTrack[];
  onChange: (music: MusicTrack[]) => void;
  canEdit: boolean;
}) {
  const team = useActiveTeam();
  const uploads = useQuery(api.library.storage.listUploads, { organizationId: team.id });
  const { send, busy } = useBrandUpload();
  const picker = useRef<HTMLInputElement>(null);

  const trackUploads = music.flatMap((track) => readUploadRef(track.file) ?? []);
  const trackNames = useQuery(
    api.library.storage.uploadNames,
    trackUploads.length > 0 ? { organizationId: team.id, ids: trackUploads } : "skip",
  );
  const isGone = (file: string) => {
    const uploadId = readUploadRef(file);
    const named = uploadId ? trackNames?.find((name) => name.id === uploadId) : undefined;
    return named !== undefined && named.fileName === null;
  };
  const fileNameOf = (file: string) => {
    const uploadId = readUploadRef(file);
    if (!uploadId) return file;
    return (
      trackNames?.find((name) => name.id === uploadId)?.fileName ??
      uploads?.find((upload) => upload._id === uploadId)?.fileName ??
      "Your upload"
    );
  };
  const withTracks = (current: MusicTrack[], files: { file: string; fileName: string }[]) => {
    const tracks = [...current];
    for (const { file, fileName } of files) {
      if (tracks.some((track) => track.file === file)) continue;
      tracks.push({
        name: trackName(
          fileName,
          tracks.map((track) => track.name),
        ),
        file,
      });
    }
    return tracks;
  };

  async function onPickFiles(files: File[]) {
    const added: { file: string; fileName: string }[] = [];
    for (const file of files) {
      const sent = await send(file);
      if (sent) added.push({ file: sent, fileName: file.name });
    }
    if (added.length > 0) onChange(withTracks(music, added));
  }

  return (
    <>
      {music.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Music tracks">
          {music.map((track, index) => (
            <li key={track.file} className="flex items-center gap-2">
              <Music className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              <Input
                aria-label={`Name of track ${index + 1}`}
                value={track.name}
                maxLength={60}
                onChange={(event) =>
                  onChange(
                    music.map((other, at) =>
                      at === index ? { ...other, name: event.target.value } : other,
                    ),
                  )
                }
                autoComplete="off"
                disabled={!canEdit}
                className="w-44 shrink-0 sm:w-56"
              />
              {isGone(track.file) ? (
                <span className="text-destructive flex min-w-0 flex-1 items-center gap-1.5 text-xs">
                  <FileX className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Removed from your uploads.{" "}
                    {canEdit ? "Upload it again, or remove the track." : ""}
                  </span>
                </span>
              ) : (
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                  {fileNameOf(track.file)}
                </span>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  onClick={() => onChange(music.filter((_, at) => at !== index))}
                >
                  <X />
                  <span className="sr-only">Remove {track.name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={picker}
            type="file"
            accept="audio/*"
            multiple
            className="sr-only"
            aria-label="Upload music"
            tabIndex={-1}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void onPickFiles(files);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            <Upload />
            {busy ? "Uploading" : "Upload music"}
          </Button>
          <UploadPicker
            lasting
            label="From uploads"
            onPick={(file) => onChange(withTracks(music, [{ file, fileName: fileNameOf(file) }]))}
          />
        </div>
      )}
    </>
  );
}
