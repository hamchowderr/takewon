import { defineTable } from "convex/server";
import { v } from "convex/values";

export const cloudDrivesTables = {
  // A team member's own Dropbox, connected from Settings. Files added to the folders they
  // pick to watch (their own, or team folders they can open) come into the team's
  // uploads, and automations can send finished files back. The dashboard has ONE Dropbox
  // app (DROPBOX_APP_KEY, DROPBOX_APP_SECRET). One Dropbox account belongs to one team.
  // Tokens are stored encrypted and never leave the server.
  dropboxConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    accountId: v.string(),
    email: v.string(),
    name: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    // When the access token stops working.
    expiresAt: v.number(),
    connectedAt: v.number(),
    // False: new files in watched folders wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // For a Dropbox team account: the team space's top folder, so team folders show up
    // beside the member's own. Missing for a personal Dropbox.
    rootNamespaceId: v.optional(v.string()),
    // Set when Dropbox stopped accepting the sign-in: the member connects again.
    needsReconnect: v.optional(v.boolean()),
    lastCheckedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_account", ["accountId"]),

  // A team member's own OneDrive, connected from Settings so footage in the folders they
  // pick comes into the team's Library. It uses the dashboard's ONE Microsoft app
  // (MICROSOFT_*), and is kept apart from microsoftConnections so recordings and files
  // switch on and off on their own. One Microsoft account's OneDrive belongs to one team.
  // Tokens are stored encrypted and never leave the server.
  oneDriveConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    msUserId: v.string(),
    email: v.string(),
    name: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    // When the access token stops working.
    expiresAt: v.number(),
    connectedAt: v.number(),
    // False: new files in watched folders wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // Set when Microsoft stopped accepting the sign-in: the member connects again.
    needsReconnect: v.optional(v.boolean()),
    lastCheckedAt: v.optional(v.number()),
    // Microsoft's watch on the whole OneDrive, which says when anything in it changes, and
    // the secret its notices carry.
    subscriptionId: v.optional(v.string()),
    subscriptionExpiresAt: v.optional(v.number()),
    clientState: v.optional(v.string()),
    // Where to ask Microsoft for what changed since the last look.
    deltaLink: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_ms_user", ["msUserId"])
    .index("by_subscription", ["subscriptionId"]),

  // A OneDrive sign-in someone started from Settings, matched when Microsoft sends them back.
  oneDriveLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // A OneDrive folder a member watches: only the files right in it. Folders are told
  // apart by OneDrive's id, which stays the same when a folder is renamed or moved.
  oneDriveFolders: defineTable({
    organizationId: v.string(),
    connectionId: v.id("oneDriveConnections"),
    folderId: v.string(),
    // Where it was when it was picked, for showing.
    path: v.string(),
    addedAt: v.number(),
  })
    .index("by_connection", ["connectionId"])
    .index("by_organization", ["organizationId"]),

  // One OneDrive file being brought in, or brought in: the toolkit streams it from
  // OneDrive straight into the team's folder, then it becomes an upload like any other.
  oneDriveImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("oneDriveConnections"),
    itemId: v.string(),
    path: v.string(),
    name: v.string(),
    // Microsoft's hash of the file's contents: the same file in two watched folders, or
    // watched by two members, comes in once.
    contentHash: v.string(),
    size: v.number(),
    modifiedAt: v.number(),
    status: v.union(
      v.literal("importing"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("duplicate"),
    ),
    uploadId: v.optional(v.id("uploads")),
    jobId: v.optional(v.id("jobs")),
    error: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_item", ["organizationId", "itemId"])
    .index("by_hash", ["organizationId", "contentHash"]),

  // A Dropbox sign-in someone started from Settings, matched when Dropbox sends them back.
  dropboxLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // A Dropbox folder a member watches. Its subfolders are watched too. `cursor` is where
  // Dropbox's list of changes in it was read up to.
  dropboxFolders: defineTable({
    organizationId: v.string(),
    connectionId: v.id("dropboxConnections"),
    path: v.string(),
    pathLower: v.string(),
    cursor: v.optional(v.string()),
    // false: only the files right in this folder (folders picked from the scan list).
    // Missing: this folder and every folder inside it.
    recursive: v.optional(v.boolean()),
    addedAt: v.number(),
  })
    .index("by_connection", ["connectionId"])
    .index("by_organization", ["organizationId"]),

  // A video being brought in from a pasted link (links.ts): the toolkit downloads it from
  // the site into the team's folder, then it becomes an upload like any other.
  linkImports: defineTable({
    organizationId: v.string(),
    url: v.string(),
    status: v.union(v.literal("importing"), v.literal("done"), v.literal("failed")),
    uploadId: v.optional(v.id("uploads")),
    jobId: v.optional(v.id("jobs")),
    error: v.optional(v.string()),
    // Brought in to copy its look: the study starts once its size and length are read.
    forLook: v.optional(v.union(v.literal("waiting"), v.literal("started"), v.literal("failed"))),
    // Put away by someone, so it no longer shows.
    dismissed: v.optional(v.boolean()),
    // Shown by this name, not its title on the site (the welcome video).
    name: v.optional(v.string()),
    createdBy: v.string(),
    at: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_upload", ["uploadId"]),

  // One Dropbox file being brought in, or brought in: the toolkit streams it from Dropbox
  // straight into the team's folder, then it becomes an upload like any other.
  dropboxImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("dropboxConnections"),
    // Dropbox's id for the file ("id:..."), which stays the same when it is moved.
    fileId: v.string(),
    path: v.string(),
    name: v.string(),
    // Dropbox's hash of the file's contents: the same file in two watched folders, or
    // watched by two members, comes in once.
    contentHash: v.string(),
    size: v.number(),
    modifiedAt: v.number(),
    status: v.union(
      v.literal("importing"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("duplicate"),
    ),
    uploadId: v.optional(v.id("uploads")),
    jobId: v.optional(v.id("jobs")),
    error: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_file", ["organizationId", "fileId"])
    .index("by_hash", ["organizationId", "contentHash"]),

  // One finished file being sent to Dropbox, or sent, for an automation switched to send
  // its files there. Big files go in pieces, `offset` bytes so far.
  dropboxSends: defineTable({
    organizationId: v.string(),
    connectionId: v.id("dropboxConnections"),
    runId: v.id("runs"),
    automationName: v.string(),
    // The file in the team's folder.
    key: v.string(),
    name: v.string(),
    size: v.number(),
    // The Dropbox folder it goes to, and where it landed once sent.
    folder: v.string(),
    // True when nobody picked a folder: it goes in the member's own folder, not the top
    // of a team space, where members often cannot add folders.
    home: v.optional(v.boolean()),
    dropboxPath: v.optional(v.string()),
    status: v.union(v.literal("sending"), v.literal("done"), v.literal("failed")),
    sessionId: v.optional(v.string()),
    offset: v.number(),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_run", ["runId"]),

  // A finished file being sent to a member's OneDrive, for an automation switched to it.
  oneDriveSends: defineTable({
    organizationId: v.string(),
    connectionId: v.id("oneDriveConnections"),
    runId: v.id("runs"),
    automationName: v.string(),
    // The file in the team's folder.
    key: v.string(),
    name: v.string(),
    size: v.number(),
    // The OneDrive folder it goes to ("/takewon/Weekly shorts"), and where it landed.
    folder: v.string(),
    oneDrivePath: v.optional(v.string()),
    webUrl: v.optional(v.string()),
    status: v.union(v.literal("sending"), v.literal("done"), v.literal("failed")),
    // Microsoft's address for sending a big file in pieces, encrypted: it lets anyone
    // holding it write the file.
    uploadUrlCipher: v.optional(v.string()),
    offset: v.number(),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_run", ["runId"]),

  // A member's Google Drive, connected from Settings through the same Google app as
  // Google Meet. Each member connects their own.
  googleDriveConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    // Google's own id for the account ("sub").
    googleUserId: v.string(),
    googleEmail: v.string(),
    googleName: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    // When the access token stops working.
    expiresAt: v.number(),
    connectedAt: v.number(),
    // False: new files in watched folders wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // Where Drive's list of changes was read up to, for finding new files.
    changesToken: v.optional(v.string()),
    // Set when Google stopped accepting the sign-in (taken back, or run out).
    signInLostAt: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    // The "takewon" folder the dashboard made in this Drive for finished files.
    sendRootId: v.optional(v.string()),
    // The last list of folders holding media, shown while the Drive is read again.
    lastScan: v.optional(
      v.object({
        at: v.number(),
        partial: v.boolean(),
        folders: v.array(
          v.object({
            folderId: v.string(),
            name: v.string(),
            files: v.number(),
            fresh: v.number(),
          }),
        ),
      }),
    ),
  })
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_google_user", ["googleUserId"]),

  // A Google Drive sign-in someone started from Settings, matched when Google sends them
  // back.
  googleDriveLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // A Google Drive folder a member watches: the files right in it come in.
  googleDriveFolders: defineTable({
    organizationId: v.string(),
    connectionId: v.id("googleDriveConnections"),
    // Drive's id for the folder, which stays the same when it is moved or renamed.
    folderId: v.string(),
    name: v.string(),
    addedAt: v.number(),
  })
    .index("by_connection", ["connectionId"])
    .index("by_organization", ["organizationId"]),

  // One Google Drive file being brought in, or brought in: the toolkit streams it from
  // Drive straight into the team's folder, then it becomes an upload like any other.
  googleDriveImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("googleDriveConnections"),
    fileId: v.string(),
    name: v.string(),
    // Drive's MD5 of the contents: the same file in two watched folders, or watched by
    // two members, comes in once.
    contentHash: v.string(),
    size: v.number(),
    modifiedAt: v.number(),
    status: v.union(
      v.literal("importing"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("duplicate"),
    ),
    uploadId: v.optional(v.id("uploads")),
    jobId: v.optional(v.id("jobs")),
    error: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_file", ["organizationId", "fileId"])
    .index("by_hash", ["organizationId", "contentHash"]),

  // One finished file being sent to Google Drive, or sent, for an automation switched to
  // send its files there. Files go up in pieces through one upload session, `offset` bytes
  // so far.
  googleDriveSends: defineTable({
    organizationId: v.string(),
    connectionId: v.id("googleDriveConnections"),
    runId: v.id("runs"),
    automationId: v.id("automations"),
    automationName: v.string(),
    // The file in the team's folder.
    key: v.string(),
    name: v.string(),
    size: v.number(),
    // Google's address for the upload under way.
    sessionUrl: v.optional(v.string()),
    offset: v.number(),
    // Drive's id for the file once sent.
    driveFileId: v.optional(v.string()),
    status: v.union(v.literal("sending"), v.literal("done"), v.literal("failed")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_run", ["runId"]),
};
