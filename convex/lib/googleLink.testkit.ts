// Linking a Google account from Settings in tests, for Google Meet and Google Drive alike:
// Better Auth starts the link with the service's scopes, Google sends the browser back to
// the shared return address, and the service's `attach` puts the account on the team.
// Not a function module: the dotted name keeps it out of deploys.
import { api } from "../_generated/api";
import type { addPerson, backend } from "../test.setup";
import { GOOGLE_DRIVE_SCOPES } from "./googleDrive";
import { GOOGLE_MEET_SCOPES } from "./googleMeet";
import { type Begun, beginLink, followBack } from "./linkAccount.testkit";

type Person = Awaited<ReturnType<typeof addPerson>>;

const SERVICES = {
  meet: {
    page: "/settings/integrations/google-meet",
    param: "meet",
    scopes: GOOGLE_MEET_SCOPES,
    attach: api.integrations.googleMeet.attach,
  },
  drive: {
    page: "/settings/integrations/google-drive",
    param: "drive",
    scopes: GOOGLE_DRIVE_SCOPES,
    attach: api.integrations.googleDrive.attach,
  },
} as const;
export type GoogleService = keyof typeof SERVICES;

/** Settings' Connect button for Google Meet or Google Drive. */
export async function beginGoogle(
  t: ReturnType<typeof backend>,
  person: Person,
  service: GoogleService,
): Promise<Begun> {
  const { page, param, scopes } = SERVICES[service];
  return await beginLink(t, person, {
    provider: "google-workspace",
    page,
    param,
    scopes: [...scopes],
  });
}

/**
 * Google sends the browser back with `query` (a code, or an error); Settings then puts the
 * linked account on the team. Gives the result Settings shows.
 */
export async function googleBack(
  t: ReturnType<typeof backend>,
  begun: Begun,
  link: { person: Person; team: string; service: GoogleService; query: string },
): Promise<string | null> {
  const { param, attach } = SERVICES[link.service];
  const result = await followBack(t, begun, {
    path: "/google-meet/callback",
    provider: "google-workspace",
    param,
    query: link.query,
  });
  if (result !== "linked") return result;
  return await link.person.as.action(attach, { organizationId: link.team });
}

/** Connects Google Meet or Google Drive from Settings, Google answering with `code`. */
export async function linkGoogle(
  t: ReturnType<typeof backend>,
  link: { person: Person; team: string; service: GoogleService; code: string },
): Promise<string | null> {
  const begun = await beginGoogle(t, link.person, link.service);
  return await googleBack(t, begun, { ...link, query: `code=${link.code}` });
}
