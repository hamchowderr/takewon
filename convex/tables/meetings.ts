import { defineTable } from "convex/server";
import { v } from "convex/values";
import { importResult, importStatus, linkStartTable } from "./shared";

export const meetingsTables = {
  // A team member's own Zoom account, connected from Settings so the cloud recordings of
  // meetings they host come into the team's uploads. The dashboard has ONE Zoom app, set
  // up once by whoever runs it (ZOOM_* env). One Zoom account belongs to one team. The
  // tokens are stored encrypted and never leave the server.
  zoomConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    zoomUserId: v.string(),
    zoomAccountId: v.string(),
    zoomEmail: v.string(),
    zoomName: v.string(),
    // The member's linked Zoom account on Better Auth ("zoom", or "zoom-account" for a
    // whole account), which holds the sign-in. Optional until every connection has moved.
    authAccountId: v.optional(v.string()),
    // The sign-in as it was kept before Better Auth held it: cleared when it moves
    // (team/accountMoves.ts), removed once every connection has moved.
    accessTokenCipher: v.optional(v.string()),
    refreshTokenCipher: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    connectedAt: v.number(),
    // False: new recordings wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // True: a Zoom account admin connected the WHOLE Zoom account through the dashboard's
    // second, admin-managed Zoom app (ZOOM_ACCOUNT_* env), so every host's recordings in
    // that account come in. zoomUserId is then the admin who connected it.
    wholeAccount: v.optional(v.boolean()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_zoom_user", ["zoomUserId"])
    .index("by_zoom_account", ["zoomAccountId"])
    .index("by_auth_account", ["authAccountId"]),

  // A Zoom sign-in someone started from Settings, matched when Zoom sends them back.
  zoomLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    // True: connecting the whole Zoom account, through the admin-managed app.
    wholeAccount: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // One Zoom recording being brought in, or brought in: the toolkit streams the file from
  // Zoom straight into the team's folder, then it becomes an upload like any other.
  zoomImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("zoomConnections"),
    meetingUuid: v.string(),
    // Zoom's id for the one file brought in (the best video of the meeting).
    recordingFileId: v.string(),
    topic: v.string(),
    startTime: v.number(),
    status: v.union(v.literal("importing"), v.literal("done"), v.literal("failed")),
    ...importResult,
    // The download token Zoom sent with the event (good for a day), encrypted. Left out
    // for a recording brought in by hand: the account's own sign-in is used.
    downloadTokenCipher: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_file", ["organizationId", "recordingFileId"])
    .index("by_job", ["jobId"]),

  // A team member's own Google account, connected from Settings so the Meet recordings of
  // meetings they organize come into the team's uploads. The dashboard has ONE Google Cloud
  // app, set up once by whoever runs it (GOOGLE_MEET_* env). One Google account belongs to
  // one team. The tokens are stored encrypted and never leave the server.
  googleMeetConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    // Google's own id for the account ("sub").
    googleUserId: v.string(),
    googleEmail: v.string(),
    googleName: v.string(),
    // The member's linked Google account on Better Auth, which holds the sign-in (see
    // convex/lib/googleLink.ts). Optional until every connection has moved there.
    authAccountId: v.optional(v.string()),
    // The sign-in as it was kept before Better Auth held it: cleared when it moves
    // (convex/team/accountMoves.ts), and removed once every connection has moved.
    accessTokenCipher: v.optional(v.string()),
    refreshTokenCipher: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    connectedAt: v.number(),
    // False: new recordings wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // Recordings of meetings that end after this come in by themselves.
    watchFrom: v.number(),
    // Set while recordings other people share with this account come in by themselves
    // too: those Meet saves after this time.
    sharedFrom: v.optional(v.number()),
    // No longer set: the dashboard stopped reading calendars (Google review, 2026-12-09).
    // Older rows keep it until their owner connects again.
    calendar: v.optional(v.boolean()),
    // Set when Google stopped accepting the sign-in (taken back, or run out).
    signInLostAt: v.optional(v.number()),
  })
    .index("by_auth_account", ["authAccountId"])
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_google_user", ["googleUserId"]),

  // A Google sign-in someone started from Settings, matched when Google sends them back.
  googleMeetLinkStarts: linkStartTable(),

  // One Meet recording being brought in, or brought in: the toolkit streams the file from
  // the organizer's Drive straight into the team's folder, then it becomes an upload.
  googleMeetImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("googleMeetConnections"),
    // Meet's name for the recording (conferenceRecords/<id>/recordings/<id>), when it was
    // found through Meet. Missing for one brought in from the list of Drive recordings.
    recordingName: v.optional(v.string()),
    driveFileId: v.string(),
    topic: v.string(),
    startTime: v.number(),
    // "duplicate": the file was already in Uploads some other way (uploadId points at it),
    // so it was not brought in again.
    status: importStatus,
    ...importResult,
  })
    .index("by_organization", ["organizationId"])
    .index("by_file", ["organizationId", "driveFileId"]),

  // A team member's own Microsoft 365 account, connected from Settings so the Teams
  // meeting recordings Teams saves to their OneDrive come into the team's uploads. The
  // dashboard has ONE Microsoft app (MICROSOFT_* env). One Microsoft account belongs to
  // one team. Better Auth holds the sign-in; tokens never leave the server.
  microsoftConnections: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    msUserId: v.string(),
    msEmail: v.string(),
    msName: v.string(),
    // The member's linked Microsoft account on Better Auth, which holds the sign-in (see
    // convex/lib/microsoftAttach.ts). Optional until every connection has moved there.
    authAccountId: v.optional(v.string()),
    // The sign-in as it was kept before Better Auth held it: cleared when it moves
    // (convex/team/accountMoves.ts), and removed once every connection has moved.
    accessTokenCipher: v.optional(v.string()),
    refreshTokenCipher: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    connectedAt: v.number(),
    // False: new recordings wait to be brought in by hand from Settings.
    autoImport: v.boolean(),
    // The OneDrive folder Teams saves recordings to, once it has been found.
    recordingsFolderId: v.optional(v.string()),
    // Microsoft's watch on the OneDrive, which tells the dashboard when files change.
    subscriptionId: v.optional(v.string()),
    subscriptionExpiresAt: v.optional(v.number()),
    // Sent back with every change notice, so a notice from anyone else is ignored.
    clientState: v.optional(v.string()),
    // Set when Microsoft stopped accepting the sign-in: the member connects again.
    needsReconnect: v.optional(v.boolean()),
    lastCheckedAt: v.optional(v.number()),
    // The member let the dashboard read files shared with them (Files.Read.All).
    sharedGranted: v.optional(v.boolean()),
    // Recordings of other people's meetings, shared with the member, come in too. Only
    // ones made after sharedSince, when it was switched on.
    includeShared: v.optional(v.boolean()),
    sharedSince: v.optional(v.number()),
    // The member let the dashboard list their Teams channels and read channel files
    // (Team.ReadBasic.All, Channel.ReadBasic.All, Files.Read.All).
    channelsGranted: v.optional(v.boolean()),
  })
    .index("by_auth_account", ["authAccountId"])
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_ms_user", ["msUserId"])
    .index("by_subscription", ["subscriptionId"]),

  // A Microsoft sign-in someone started from Settings, matched when Microsoft sends them back.
  microsoftLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
    // Started from the "shared with me" switch: asks for reading shared files too.
    shared: v.optional(v.boolean()),
    // Started from "Add a channel": asks for listing the member's Teams channels and
    // reading their files too.
    channels: v.optional(v.boolean()),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // A Teams channel a member watches for meeting recordings. Recordings of meetings held
  // in a channel are saved in the channel's SharePoint files, in a Recordings folder, not
  // in anyone's OneDrive. New ones made after `since` come into the team's uploads.
  microsoftChannels: defineTable({
    organizationId: v.string(),
    connectionId: v.id("microsoftConnections"),
    teamId: v.string(),
    teamName: v.string(),
    channelId: v.string(),
    channelName: v.string(),
    // The SharePoint drive the channel's files are in, and the channel's folder there.
    driveId: v.string(),
    folderId: v.string(),
    // The Recordings folder inside it, once Teams has made one.
    recordingsFolderId: v.optional(v.string()),
    since: v.number(),
  })
    .index("by_connection", ["connectionId"])
    .index("by_organization", ["organizationId"]),

  // One Teams recording being brought in, or brought in: the toolkit streams the file from
  // OneDrive straight into the team's folder, then it becomes an upload like any other.
  microsoftImports: defineTable({
    organizationId: v.string(),
    connectionId: v.id("microsoftConnections"),
    // OneDrive's id for the recording's file.
    itemId: v.string(),
    // The OneDrive it is in, when it was shared with the member; none for their own.
    driveId: v.optional(v.string()),
    topic: v.string(),
    startTime: v.number(),
    status: v.union(v.literal("importing"), v.literal("done"), v.literal("failed")),
    ...importResult,
  })
    .index("by_organization", ["organizationId"])
    .index("by_item", ["organizationId", "itemId"]),
};
