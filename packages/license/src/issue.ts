/**
 * Issuing a Business licence key for a paid invoice. Pure functions, so they give the
 * same answer wherever issuing runs. The licence id comes from the invoice and the issue
 * time is the payment time, and Ed25519 signatures are deterministic, so a retried
 * payment webhook signs the very same key.
 */
import { EDITION_FEATURES } from "./features";
import { type Licence, type LicencePayload, PUBLIC_KEYS, publicKeyFor, signKey } from "./key";

/** One year of updates, in seconds. */
export const UPDATES_SECONDS = 365 * 24 * 60 * 60;

/** A paid invoice, as the issuer needs it. */
export type PaidInvoice = {
  /** The invoice id (Stripe's `in_…`). */
  id: string;
  /** When it was paid, Unix seconds. */
  paidAt: number;
  /** Where the key goes, and who it is for. */
  email: string;
  /** The buyer's company or name, as on the invoice. */
  name: string;
};

/**
 * The licence a paid Business invoice buys: every paid feature and one year of updates.
 * A renewal (`renews`, the licence being renewed) adds a year to the later of its old end
 * and the payment day, so paying late still gets a full year.
 */
export function businessLicence(
  invoice: PaidInvoice,
  kid: string,
  renews?: Pick<Licence, "updatesUntil">,
): LicencePayload {
  const email = invoice.email.trim().toLowerCase();
  if (!email.includes("@")) throw new Error("The invoice has no email to send the key to.");
  const id = invoice.id.trim();
  if (!id) throw new Error("The invoice has no id.");
  const from = Math.max(renews?.updatesUntil ?? invoice.paidAt, invoice.paidAt);
  return {
    v: 1,
    kid,
    lid: `lic_${id}`,
    edition: "paid",
    features: [...EDITION_FEATURES.paid],
    quotas: {},
    email,
    name: invoice.name.trim() || email,
    iat: invoice.paidAt,
    updatesUntil: from + UPDATES_SECONDS,
    order: id,
  };
}

/** Refuses a private key that does not match the public key builds trust for its id. */
function assertTrusted(
  signing: { kid: string; privateKeyHex: string },
  publicKeys: Readonly<Record<string, string>> = PUBLIC_KEYS,
): void {
  const trusted = publicKeys[signing.kid];
  if (!trusted || publicKeyFor(signing.privateKeyHex) !== trusted) {
    throw new Error(`The signing key does not match the trusted public key for ${signing.kid}.`);
  }
}

/**
 * Signs the Business key for a paid invoice. Refuses a private key that does not match
 * the public key builds trust for `kid`, so no key is issued that no copy would accept.
 */
export function issueBusinessKey(
  invoice: PaidInvoice,
  signing: { kid: string; privateKeyHex: string },
  options: {
    renews?: Pick<Licence, "updatesUntil">;
    publicKeys?: Readonly<Record<string, string>>;
  } = {},
): string {
  assertTrusted(signing, options.publicKeys);
  return signKey(businessLicence(invoice, signing.kid, options.renews), signing.privateKeyHex);
}

/** Who a free Registered key is for, as the licence service gets it from a copy. */
export type Registration = {
  /** Where the key goes. */
  email: string;
  /** When it is issued, Unix seconds. */
  at: number;
  /** The licence id, chosen by the service and kept with the key. */
  lid: string;
};

/**
 * The licence a free registration gets: the Registered extras, for every version, with
 * no order behind it. Like n8n's free community key, it never runs out.
 */
export function registeredLicence(registration: Registration, kid: string): LicencePayload {
  const email = registration.email.trim().toLowerCase();
  if (!email.includes("@")) throw new Error("A free key needs an email to send it to.");
  const lid = registration.lid.trim();
  if (!lid) throw new Error("A free key needs a licence id.");
  return {
    v: 1,
    kid,
    lid,
    edition: "registered",
    features: [...EDITION_FEATURES.registered],
    quotas: {},
    email,
    name: email,
    iat: registration.at,
    updatesUntil: null,
    order: null,
  };
}

/** Signs a free Registered key. Refuses a signing key no copy would accept, as above. */
export function issueRegisteredKey(
  registration: Registration,
  signing: { kid: string; privateKeyHex: string },
  options: { publicKeys?: Readonly<Record<string, string>> } = {},
): string {
  assertTrusted(signing, options.publicKeys);
  return signKey(registeredLicence(registration, signing.kid), signing.privateKeyHex);
}
