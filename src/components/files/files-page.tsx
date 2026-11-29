"use client";

import { FilesView } from "./files-view";

/**
 * The team's storage, as folders: every team starts with the same ones (Uploads, a folder
 * per platform, Finished and so on). What automations made, by run, is on the Library's
 * Recently Made tab.
 */
export function FilesPage() {
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Files</h1>
        <p className="text-muted-foreground text-sm">
          Your storage, as folders. Rename, move and sort files here, and the automations that use
          them keep working. Automations can read from and save into any of these folders.
        </p>
      </div>
      <div className="flex flex-col gap-4 md:gap-6">
        <FilesView />
      </div>
    </>
  );
}
