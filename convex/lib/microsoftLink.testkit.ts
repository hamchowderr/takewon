// Linking a Microsoft account from Settings in tests, for Microsoft 365 recordings and
// OneDrive alike: Better Auth starts the link with the service's scopes, Microsoft sends
// the browser back to the shared return address, and the service's `attach` puts the
// account on the team. Not a function module: the dotted name keeps it out of deploys.
import { api } from "../_generated/api";
import type { addPerson, backend } from "../test.setup";
import { type Begun, beginLink, followBack } from "./linkAccount.testkit";
import { MICROSOFT_SCOPES, ONEDRIVE_SCOPES } from "./microsoftScopes";

type Person = Awaited<ReturnType<typeof addPerson>>;

const SERVICES = {
  microsoft: {
    page: "/settings/integrations/microsoft",
    param: "microsoft",
    scopes: MICROSOFT_SCOPES,
    attach: api.integrations.microsoft.attach,
  },
  onedrive: {
    page: "/settings/integrations/onedrive",
    param: "onedrive",
    scopes: ONEDRIVE_SCOPES,
    attach: api.integrations.oneDrive.attach,
  },
} as const;
export type MicrosoftService = keyof typeof SERVICES;

/** The scopes the last link asked Microsoft for, which the stand-ins grant on consent. */
let asked: string[] = [];
export const lastAsked = () => asked;

/** Settings' Connect button for Microsoft 365 recordings or OneDrive. */
export async function beginMicrosoft(
  t: ReturnType<typeof backend>,
  person: Person,
  service: MicrosoftService,
  scopes?: string[],
): Promise<Begun> {
  const { page, param } = SERVICES[service];
  const begun = await beginLink(t, person, {
    provider: "microsoft",
    page,
    param,
    scopes: scopes ?? [...SERVICES[service].scopes],
  });
  asked = (new URL(begun.url).searchParams.get("scope") ?? "").split(" ").filter(Boolean);
  return begun;
}

/**
 * Microsoft sends the browser back with `query` (a code, or an error); Settings then puts
 * the linked account on the team. Gives the result Settings shows.
 */
export async function microsoftBack(
  t: ReturnType<typeof backend>,
  begun: Begun,
  link: { person: Person; team: string; service: MicrosoftService; query: string },
): Promise<string | null> {
  const { param, attach } = SERVICES[link.service];
  const result = await followBack(t, begun, {
    path: "/microsoft/callback",
    provider: "microsoft",
    param,
    query: link.query,
  });
  if (result !== "linked") return result;
  return await link.person.as.action(attach, { organizationId: link.team });
}

/** Connects a Microsoft service from Settings, Microsoft answering with `code`. */
export async function linkMicrosoft(
  t: ReturnType<typeof backend>,
  link: {
    person: Person;
    team: string;
    service: MicrosoftService;
    code: string;
    scopes?: string[];
  },
): Promise<string | null> {
  const begun = await beginMicrosoft(t, link.person, link.service, link.scopes);
  return await microsoftBack(t, begun, { ...link, query: `code=${link.code}` });
}
