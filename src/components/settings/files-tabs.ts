/**
 * The tabs of a Files app (Dropbox, Google Drive, OneDrive). Once it is connected the
 * page opens on Folders, since the folders are what a person came for. Before that, or
 * when the sign-in needs doing again, it opens on Connection.
 */
export function filesTabs({
  connected,
  needsSignIn = false,
  history,
}: {
  connected: boolean;
  needsSignIn?: boolean;
  history: boolean;
}) {
  const connection = { id: "connection", label: "Connection" };
  const folders = { id: "folders", label: "Folders" };
  if (connected && !needsSignIn) return [folders, connection];
  return connected || history ? [connection, folders] : [connection];
}
