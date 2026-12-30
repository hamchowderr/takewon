// What the dashboard asks Microsoft for, for Microsoft 365 recordings and OneDrive files,
// and what a linked Microsoft account was granted. No database or network here.

/** Microsoft 365 recordings: who you are, and reading your own files. */
export const MICROSOFT_SCOPES = ["offline_access", "User.Read", "Files.Read"];

/** Asked for too once a member switches on recordings shared with them. */
export const SHARED_SCOPE = "Files.Read.All";

/**
 * Asked for too once a member adds a Teams channel: listing their teams and channels, and
 * reading the channel's files in SharePoint, where Teams saves channel meeting recordings.
 */
export const CHANNEL_SCOPES = ["Team.ReadBasic.All", "Channel.ReadBasic.All", "Files.Read.All"];

/**
 * OneDrive files: who you are, and reading and writing your own files (to bring footage in
 * and send finished clips back). Not Files.ReadWrite.All, which people at most companies
 * can no longer approve without their IT admin.
 */
export const ONEDRIVE_SCOPES = ["offline_access", "User.Read", "Files.ReadWrite"];

/** What a recordings sign-in asks for, from what the member allows: shared files, channels. */
export function scopesFor(asked: { shared?: boolean; channels?: boolean }): string[] {
  return [
    ...new Set([
      ...MICROSOFT_SCOPES,
      ...(asked.shared ? [SHARED_SCOPE] : []),
      ...(asked.channels ? CHANNEL_SCOPES : []),
    ]),
  ];
}

/**
 * The scopes an account holds, as Better Auth stores them (comma-separated) or Microsoft
 * sends them (space-separated, sometimes with Graph's address in front), in lower case.
 */
function held(scope: string | null | undefined): Set<string> {
  return new Set(
    (scope ?? "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((one) => one.replace(/^https:\/\/graph\.microsoft\.com\//i, "").toLowerCase()),
  );
}

/** What a linked Microsoft account lets the dashboard do, from its scopes. */
export function grantsIn(scope: string | null | undefined) {
  const has = held(scope);
  const all = (names: string[]) => names.every((name) => has.has(name.toLowerCase()));
  const shared = all([SHARED_SCOPE]) || has.has("files.readwrite.all");
  return {
    /** Reading the member's own files: recordings in their OneDrive. */
    files: shared || has.has("files.read") || has.has("files.readwrite"),
    /** Reading and writing the member's own files: OneDrive both ways. */
    oneDrive: has.has("files.readwrite") || has.has("files.readwrite.all"),
    shared,
    channels: shared && all(["Team.ReadBasic.All", "Channel.ReadBasic.All"]),
  };
}
