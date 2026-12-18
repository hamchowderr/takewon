"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation } from "convex/react";
import { useCallback, useMemo } from "react";

import { ImportList, SendList } from "./cloud-activity";
import { CloudFolderPicker, type FolderRow, parentOf } from "./cloud-folders";

type WatchedOneDriveFolder = {
  _id: Id<"oneDriveFolders">;
  folderId: string;
  path: string;
};

type OneDriveImportRow = {
  _id: Id<"oneDriveImports">;
  name: string;
  path: string;
  status: "importing" | "done" | "failed" | "duplicate";
  error: string | null;
};

type OneDriveSendRow = {
  _id: Id<"oneDriveSends">;
  name: string;
  automationName: string;
  folder: string;
  oneDrivePath: string | null;
  webUrl: string | null;
  size: number;
  offset: number;
  status: "sending" | "done" | "failed";
  error: string | null;
};

/** How a OneDrive folder reads in the list: the very top is all of OneDrive. */
function oneDriveLabel(path: string): string {
  return path === "/" ? "All of OneDrive" : path;
}

/** The folders in the person's OneDrive with media, to tick and bring in. */
export function OneDriveFolders({ watched }: { watched: WatchedOneDriveFolder[] }) {
  const scan = useAction(api.integrations.oneDriveFiles.scan);
  const pullIn = useAction(api.integrations.oneDriveFiles.pullIn);
  const removeFolder = useMutation(api.integrations.oneDriveFiles.removeFolder);
  const keyed = useMemo(() => watched.map((one) => ({ ...one, key: one.folderId })), [watched]);
  const watchedRow = useCallback(
    (one: WatchedOneDriveFolder): FolderRow => ({
      key: one.folderId,
      id: one.folderId,
      path: one.path,
      name: one.path === "/" ? "OneDrive" : one.path.slice(one.path.lastIndexOf("/") + 1),
      label: oneDriveLabel(one.path),
      files: null,
      fresh: 0,
      watched: true,
    }),
    [],
  );
  return (
    <CloudFolderPicker
      service="OneDrive"
      idPrefix="onedrive-folder"
      watched={keyed}
      watchedRow={watchedRow}
      scan={async (organizationId) => {
        const result = await scan({ organizationId });
        return {
          partial: result.partial,
          folders: result.folders.map((one) => ({
            ...one,
            key: one.folderId,
            id: one.folderId,
            label: oneDriveLabel(one.path),
          })),
        };
      }}
      pullIn={(organizationId, folderIds) => pullIn({ organizationId, folderIds })}
      remove={(folderId) => removeFolder({ folderId })}
    />
  );
}

/** What came in from OneDrive lately, and why anything did not. */
export function OneDriveImports({ imports }: { imports: OneDriveImportRow[] }) {
  return (
    <ImportList
      service="OneDrive"
      imports={imports.map((one) => ({ ...one, where: parentOf(one.path) }))}
    />
  );
}

/** Finished files automations sent to OneDrive lately, with a way to send a failed one again. */
export function OneDriveSends({ sends }: { sends: OneDriveSendRow[] }) {
  const sendAgain = useMutation(api.integrations.oneDriveSend.sendAgain);
  return (
    <SendList
      service="OneDrive"
      sends={sends.map((one) => ({
        ...one,
        detail: `${one.automationName} · ${one.oneDrivePath ? parentOf(one.oneDrivePath) : one.folder}`,
      }))}
      sendAgain={(sendId) => sendAgain({ sendId })}
    />
  );
}
