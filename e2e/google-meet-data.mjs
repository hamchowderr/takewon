// What the Google stand-in (e2e/google-meet-stand-in.mjs) and the browser tests agree on:
// the account and its Meet recordings. Plain data, so a test can import it without
// starting anything.

export const GOOGLE_PORT = 8771;
export const GOOGLE = `http://127.0.0.1:${GOOGLE_PORT}`;
export const GOOGLE_USER = {
  sub: "google-user-stand-in",
  email: "host@harbour.test",
  name: "Harbour Host",
};

/**
 * One meeting that took place, its recording as Meet lists it, and the file Meet saved to
 * Drive (whose name carries the meeting's title).
 */
export function meeting(id = "past-meeting-1", title = "Client Kickoff", endedAgoMs = 2 * 864e5) {
  const end = Date.now() - endedAgoMs;
  const start = end - 37 * 60 * 1000;
  const file = `driveFile${id.replace(/[^A-Za-z0-9]/g, "")}0001`;
  return {
    conference: {
      name: `conferenceRecords/${id}`,
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
    },
    recording: {
      name: `conferenceRecords/${id}/recordings/rec-${id}`,
      state: "FILE_GENERATED",
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
      driveDestination: { file, exportUri: `https://drive.google.com/file/d/${file}/view` },
    },
    file: {
      id: file,
      name: `${title} (${new Date(start).toISOString().slice(0, 10)} 10:02 GMT-8) - Recording`,
      // Each recording its own size: the dashboard takes the same size for the same file.
      size: String(
        48_000_000 + ([...id].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7) % 999_983),
      ),
      mimeType: "video/mp4",
      createdTime: new Date(end).toISOString(),
      videoMediaMetadata: { durationMillis: String(37 * 60 * 1000) },
    },
  };
}

/**
 * A recording from long ago that only Drive still has: Meet forgets meetings after 30 days,
 * so it is not among the meetings, only among the files.
 */
export function oldRecording() {
  const saved = Date.now() - 400 * 864e5;
  return {
    id: "driveFileAnnualReview0001",
    name: "Annual Review - 2025/10/14 15:00 PDT - Recording",
    size: "61000000",
    mimeType: "video/mp4",
    createdTime: new Date(saved).toISOString(),
    videoMediaMetadata: { durationMillis: String(52 * 60 * 1000) },
  };
}

/** A recording of someone else's meeting, in their Drive, shared with the signed-in person. */
export function sharedRecording() {
  const saved = Date.now() - 30 * 864e5;
  return {
    id: "driveFileSharedCall0001",
    name: "Partner Sync (2026-10-20 09:00 GMT-7) - Recording",
    size: "23000000",
    mimeType: "video/mp4",
    createdTime: new Date(saved).toISOString(),
    videoMediaMetadata: { durationMillis: String(21 * 60 * 1000) },
    owners: [{ displayName: "Pat Rivera", emailAddress: "pat@partner.test", me: false }],
  };
}

/**
 * A recording Meet named only by its meeting code, since the meeting was not started from
 * a calendar invite, and the calendar event that links to that call (which gives its name).
 */
export function codeNamedRecording() {
  const saved = Date.now() - 9 * 864e5;
  return {
    id: "driveFileCodeNamed0001",
    name: `kqp-wmzt-rsv (${new Date(saved).toISOString().slice(0, 10)} 14:00 GMT-8) - Recording`,
    size: "34000000",
    mimeType: "video/mp4",
    createdTime: new Date(saved).toISOString(),
    videoMediaMetadata: { durationMillis: String(28 * 60 * 1000) },
  };
}

export function codeNamedEvent() {
  return {
    summary: "Design Review",
    hangoutLink: "https://meet.google.com/kqp-wmzt-rsv",
    conferenceData: { conferenceId: "kqp-wmzt-rsv" },
  };
}

/** Google Drive's own folders for the watched-folders test, as Drive lists them. */
export const DRIVE_FOLDERS = [
  { id: "driveFolderRawFootage01", name: "Raw footage" },
  { id: "driveFolderPodcast0002", name: "Podcast" },
  { id: "driveFolderPaperwork03", name: "Paperwork" },
];

/** One file in a Drive folder, as Drive lists it with the fields the dashboard asks for. */
export function driveFile(id, name, mimeType, folderId, size) {
  return {
    id,
    name,
    mimeType,
    size: String(size),
    md5Checksum: `md5${id}`,
    modifiedTime: new Date(Date.now() - 3 * 864e5).toISOString(),
    trashed: false,
    parents: [folderId],
  };
}

/** What is in those folders to start with: two videos, a sound, and a document. */
export function driveFiles() {
  const [raw, podcast, paperwork] = DRIVE_FOLDERS.map((one) => one.id);
  return [
    driveFile("driveMediaInterview001", "Interview.mov", "video/quicktime", raw, 41_000_000),
    driveFile("driveMediaStreetBroll02", "Street broll.mp4", "video/mp4", raw, 22_000_000),
    driveFile("driveMediaEpisode12003", "Episode 12.mp3", "audio/mpeg", podcast, 9_000_000),
    driveFile("driveDocInvoice0000004", "Invoice.pdf", "application/pdf", paperwork, 80_000),
  ];
}
