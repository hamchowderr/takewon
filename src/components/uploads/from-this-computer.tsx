"use client";

import { Download, FolderOpen, FolderPlus, Laptop, MonitorPlay, X } from "lucide-react";
import Image from "next/image";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  DropboxLogo,
  GoogleDriveLogo,
  ICloudLogo,
  ObsLogo,
  OneDriveLogo,
  ZoomLogo,
} from "@/components/brand-logos";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { LIST_ROW, LIST_ROWS } from "@/components/ui/item-list";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";
import {
  chooseSourceFolderOnDesktop,
  type DesktopWatch,
  type FoundSource,
  foundSourcesOnDesktop,
  inDesktopApp,
  unwatchFolderOnDesktop,
  watchedFoldersOnDesktop,
  watchSourceOnDesktop,
} from "@/lib/desktop";
import { useActiveTeam } from "@/lib/team-context";

/**
 * # From This Computer
 *
 * In the desktop app, the Library can bring in new files from the folders other apps on
 * this computer already save to: Zoom's local recordings, OBS, Windows screen recordings,
 * and folders in Google Drive, OneDrive, Dropbox and iCloud. The app finds them; nothing is
 * read until a folder is ticked. From then on its new videos, sounds and pictures go into
 * Uploads, in a folder named after the app, while the app is open (it runs in the tray).
 */

const OTHER: FoundSource = {
  id: "other",
  name: "This Computer",
  kind: "drive",
  path: "",
  media: null,
  onlineOnly: false,
};

/** Each source's logo on its own soft tile. */
function SourceTile({ id }: { id: string }) {
  const base = id.replace(/-(business|\d+)$/, "");
  const tiles: Record<string, { tile: string; mark: ReactNode }> = {
    zoom: { tile: "bg-[#0B5CFF] text-white", mark: <ZoomLogo className="size-7" /> },
    obs: { tile: "bg-[#302E31] text-white", mark: <ObsLogo className="size-5" /> },
    captures: { tile: "bg-muted", mark: <MonitorPlay className="size-5" /> },
    "screen-recordings": { tile: "bg-muted", mark: <MonitorPlay className="size-5" /> },
    // CapCut's app icon, white on black; the file is drawn black on white.
    capcut: {
      tile: "bg-black",
      mark: (
        <Image
          src="/logos/editors/capcut.svg"
          alt=""
          width={36}
          height={36}
          className="size-9 rounded-lg invert"
        />
      ),
    },
    downloads: { tile: "bg-muted", mark: <Download className="size-5" /> },
    "google-drive": {
      tile: "bg-muted text-[#4285F4]",
      mark: <GoogleDriveLogo className="size-5" />,
    },
    onedrive: { tile: "bg-[#0078D4] text-white", mark: <OneDriveLogo className="size-5" /> },
    dropbox: { tile: "bg-[#0061FF] text-white", mark: <DropboxLogo className="size-5" /> },
    icloud: { tile: "bg-muted text-[#3693F3]", mark: <ICloudLogo className="size-5" /> },
  };
  const { tile, mark } = tiles[base] ?? { tile: "bg-muted", mark: <Laptop className="size-5" /> };
  return (
    <span
      aria-hidden="true"
      data-source-tile={base}
      className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tile}`}
    >
      {mark}
    </span>
  );
}

/** "12 videos, sounds and pictures there now", in plain words. */
export function mediaCount(count: number | null): string {
  if (count === null) return "";
  if (count === 0) return "Nothing there yet";
  const shown = count >= 999 ? "999 or more" : String(count);
  return `${shown} ${count === 1 ? "video, sound or picture" : "videos, sounds and pictures"} there now`;
}

/** The name a watched folder is shown by: its path inside the drive, or the whole path. */
export function insideName(folder: string, root: string): string {
  if (root && folder.startsWith(root)) {
    const rest = folder.slice(root.length).replace(/^[\\/]+/, "");
    return rest || folder;
  }
  return folder;
}

/**
 * What each recording folder is called in the list. Two folders from the same app (OBS saving
 * to Videos and to Videos\Content) would otherwise both read "OBS", so a repeated name gets
 * its folder's own name after it: "OBS · Content".
 */
export function folderLabels(folders: Pick<FoundSource, "id" | "name" | "path">[]) {
  const labels = new Map<string, string>();
  for (const source of folders) {
    const repeated = folders.filter((other) => other.name === source.name).length > 1;
    const last = source.path.split(/[\\/]/).filter(Boolean).pop();
    labels.set(source.id, repeated && last ? `${source.name} · ${last}` : source.name);
  }
  return labels;
}

export function useFromThisComputer() {
  const team = useActiveTeam();
  const [found, setFound] = useState<FoundSource[] | null | undefined>(undefined);
  const [watched, setWatched] = useState<DesktopWatch[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const look = useCallback(async () => {
    const [sources, watches] = await Promise.all([
      foundSourcesOnDesktop(),
      watchedFoldersOnDesktop(),
    ]);
    setFound(sources);
    setWatched(watches.filter((watch) => watch.sourceId));
  }, []);

  async function act(key: string, step: () => Promise<unknown>) {
    setBusy(key);
    try {
      await step();
      await look();
    } catch (caught) {
      // The app answers with plain text; the backend with its own message.
      toast.error(
        typeof caught === "string" ? caught : errorMessage(caught, "That didn't work. Try again."),
      );
    } finally {
      setBusy(null);
    }
  }

  const watchesOf = (source: FoundSource) =>
    watched.filter((watch) => watch.sourceId === source.id);

  return {
    found,
    look,
    busy,
    watchesOf,
    tick: (source: FoundSource, on: boolean) =>
      act(source.id, async () => {
        const current = watchesOf(source)[0];
        if (!on && current) return unwatchFolderOnDesktop(current.automationId);
        if (on) {
          return watchSourceOnDesktop({
            organizationId: team.id,
            sourceId: source.id,
            folder: null,
            downloadOnline: false,
          });
        }
      }),
    choose: (source: FoundSource) =>
      act(source.id, async () => {
        const folder = await chooseSourceFolderOnDesktop(source.id);
        if (!folder) return;
        await watchSourceOnDesktop({
          organizationId: team.id,
          sourceId: source.id,
          folder,
          downloadOnline: false,
        });
        // No toast: the folder shows in the list at once, and a toast would cover the window.
      }),
    setDownload: (source: FoundSource, watch: DesktopWatch, on: boolean) =>
      act(watch.automationId, () =>
        watchSourceOnDesktop({
          organizationId: team.id,
          sourceId: source.id,
          folder: watch.folder,
          downloadOnline: on,
        }),
      ),
    stop: (watch: DesktopWatch) =>
      act(watch.automationId, () => unwatchFolderOnDesktop(watch.automationId)),
  };
}

type FromThisComputer = ReturnType<typeof useFromThisComputer>;

function FolderRow({
  source,
  label,
  here,
}: {
  source: FoundSource;
  label: string;
  here: FromThisComputer;
}) {
  const on = here.watchesOf(source).length > 0;
  const id = `source-${source.id}`;
  return (
    <li className={`flex items-center gap-3 ${LIST_ROW}`} data-source={source.id}>
      <SourceTile id={source.id} />
      <div className="flex min-w-0 flex-1 flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-muted-foreground truncate text-xs" title={source.path}>
          {source.path}
        </span>
        <span className="text-muted-foreground text-xs">{mediaCount(source.media)}</span>
      </div>
      <Switch
        id={id}
        checked={on}
        disabled={here.busy === source.id}
        aria-label={`Bring in new files from ${label}`}
        onCheckedChange={(checked) => void here.tick(source, checked)}
      />
    </li>
  );
}

function DriveRow({ source, here }: { source: FoundSource; here: FromThisComputer }) {
  const watches = here.watchesOf(source);
  const other = source.id === OTHER.id;
  return (
    <li className={`flex flex-col gap-2 ${LIST_ROW}`} data-source={source.id}>
      <div className="flex items-center gap-3">
        <SourceTile id={source.id} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{other ? "Another folder" : source.name}</span>
          <span
            className={`text-muted-foreground text-xs ${other ? "" : "truncate"}`}
            title={other ? undefined : source.path}
          >
            {other ? "Any folder on this computer, such as a camera's import folder" : source.path}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={here.busy === source.id}
          onClick={() => void here.choose(source)}
        >
          <FolderPlus />
          {watches.length ? "Add a folder" : "Choose a folder"}
        </Button>
      </div>
      {watches.length > 0 && (
        <ul className="flex flex-col gap-1 pl-12" aria-label={`Folders in ${source.name}`}>
          {watches.map((watch) => (
            <li
              key={watch.automationId}
              className="bg-background flex flex-col gap-1 rounded-lg px-3 py-2"
            >
              <div className="flex items-center gap-2 text-sm">
                <FolderOpen className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate" title={watch.folder}>
                  {insideName(watch.folder, source.path)}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={`Stop bringing in ${insideName(watch.folder, source.path)}`}
                  disabled={here.busy === watch.automationId}
                  onClick={() => void here.stop(watch)}
                >
                  <X />
                </Button>
              </div>
              {source.onlineOnly && (
                <label className="text-muted-foreground flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={Boolean(watch.downloadOnline)}
                    disabled={here.busy === watch.automationId}
                    onCheckedChange={(checked) =>
                      void here.setDownload(source, watch, checked === true)
                    }
                  />
                  Also download files kept online only
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The list of places, for the From This Computer window. */
export function FromThisComputerList({ here }: { here: FromThisComputer }) {
  const { found } = here;
  if (found === undefined) {
    return <p className="text-muted-foreground text-sm">Looking for folders on this computer…</p>;
  }
  if (found === null) {
    return (
      <p className="text-muted-foreground text-sm">
        This needs the newest version of the app. It updates itself; restart it from its tray menu
        when it offers to.
      </p>
    );
  }
  const folders = found.filter((source) => source.kind === "folder");
  const drives = found.filter((source) => source.kind === "drive");
  const labels = folderLabels(folders);
  // min-w-0: the window is a grid, whose column otherwise grows to the longest path and
  // pushes the switches and buttons past its edge.
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {found.length === 0 && (
        <p className="text-muted-foreground text-sm">
          No Zoom, OBS, screen recording or synced drive folders were found. You can still choose
          any folder below.
        </p>
      )}
      {folders.length > 0 && (
        <section aria-label="Recording folders" className="flex flex-col gap-2">
          <h3 className="text-muted-foreground text-xs font-medium">Where your apps record</h3>
          <ul className={LIST_ROWS}>
            {folders.map((source) => (
              <FolderRow
                key={source.id}
                source={source}
                label={labels.get(source.id) ?? source.name}
                here={here}
              />
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Synced folders" className="flex flex-col gap-2">
        <h3 className="text-muted-foreground text-xs font-medium">
          {drives.length ? "Folders you sync" : "Anything else"}
        </h3>
        <ul className={LIST_ROWS}>
          {drives.map((source) => (
            <DriveRow key={source.id} source={source} here={here} />
          ))}
          <DriveRow source={OTHER} here={here} />
        </ul>
      </section>
      <p className="text-muted-foreground text-xs">
        Only files added from now on come in, and only videos, sounds and pictures. Each goes to
        Uploads in a folder named after where it came from, while this app is open.
      </p>
    </div>
  );
}

/**
 * Not on a Mac yet: macOS asks again for each folder after every update of an app that is
 * not signed, so it waits for the signed app.
 */
export function offeredHere(): boolean {
  if (!inDesktopApp()) return false;
  return !/Macintosh|Mac OS X/.test(typeof navigator === "undefined" ? "" : navigator.userAgent);
}

/** The From This Computer button for the top of the Library. Nothing outside the app. */
export function FromThisComputerButton() {
  const [desktop] = useState(offeredHere);
  const [open, setOpen] = useState(false);
  const here = useFromThisComputer();
  const { look } = here;
  useEffect(() => {
    if (open) void look();
  }, [open, look]);
  if (!desktop) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Laptop />
        From this computer
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* Never taller than the window: a long list scrolls inside it. */}
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Bring in from this computer</DialogTitle>
            <DialogDescription>
              Tick the folders your apps save to, and their new recordings come into Uploads by
              themselves.
            </DialogDescription>
          </DialogHeader>
          <FromThisComputerList here={here} />
        </DialogContent>
      </Dialog>
    </>
  );
}
