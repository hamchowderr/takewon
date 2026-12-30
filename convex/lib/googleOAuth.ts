/**
 * The dashboard's one Google app, shared by Google Meet and Google Drive
 * (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET). Better Auth does the sign-in
 * (lib/linkProviders/google.ts).
 */

/** Whether this dashboard has a Google app set up. */
export function googleReady(): boolean {
  return Boolean(process.env.GOOGLE_MEET_CLIENT_ID && process.env.GOOGLE_MEET_CLIENT_SECRET);
}
