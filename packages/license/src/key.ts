import { ed25519 } from "@noble/curves/ed25519.js";
import { type Edition, FEATURES, type Feature, type Quotas } from "./features";

/**
 * takewon licence keys. A key is the signed certificate itself, one line of text:
 *
 *   TKW1.<base64url payload JSON>.<base64url Ed25519 signature>
 *
 * The app checks it with no network, against the public keys built into the app
 * (PUBLIC_KEYS, by key id). Nothing is activated online, so a key works on an
 * offline server for good. Revocation after a refund comes from a signed refund list
 * (TKWR1, same shape) that an online copy reads once a day.
 *
 * Each format signs its prefix together with the payload, so a refund list can never
 * pass as a key or the other way round.
 */

export const KEY_PREFIX = "TKW1";
export const REFUND_LIST_PREFIX = "TKWR1";

/** A key whose issue time is further ahead of this clock than this is refused. */
export const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

/**
 * Public keys this build trusts, by key id, as 64 hex characters. A new key id ships in
 * a release before any licence is signed with it; old ids stay so old licences keep
 * working. The private half of k1 is kept in Infisical (prod /takewon,
 * TAKEWON_LICENSE_SIGNING_KEY) and nowhere else.
 */
export const PUBLIC_KEYS: Readonly<Record<string, string>> = {
  k1: "9bf3f3b58c033ac02918f954301b8b9d1fdbcfbd8ff8a7b1370fd115d6a81566",
};

export type KeyEdition = Exclude<Edition, "community">;

/** What a licence key says, as signed. */
export type LicencePayload = {
  /** Payload version. */
  v: 1;
  /** Id of the signing key. */
  kid: string;
  /** Licence id. */
  lid: string;
  edition: KeyEdition;
  /** Features the key unlocks. Names this build does not know are kept but unused. */
  features: string[];
  /** Number overrides on the edition's quotas (-1 is no limit). */
  quotas: Partial<Quotas>;
  email: string;
  name: string;
  /** Issue time, Unix seconds. */
  iat: number;
  /** Builds released on or before this time (Unix seconds) keep paid features; null is for good. */
  updatesUntil: number | null;
  /** The order that paid for it, or null for a free key. */
  order: string | null;
};

/** A key that checked out, with only the features this build knows. */
export type Licence = Omit<LicencePayload, "features"> & { features: Feature[] };

export type KeyProblem = "malformed" | "unknown_kid" | "bad_signature" | "issued_in_future";

export type KeyCheck =
  { ok: true; licence: Licence } | { ok: false; problem: KeyProblem; message: string };

export const KEY_MESSAGES: Record<KeyProblem, string> = {
  malformed: "This isn't a takewon licence key. Paste the whole key, starting with TKW1.",
  unknown_kid: "This key is newer than this copy of takewon. Update takewon, then paste it again.",
  bad_signature: "This licence key isn't valid. Paste it again exactly as it was sent.",
  issued_in_future:
    "This licence key was issued after this computer's date. Check the date and time on this computer.",
};

type PublicKeys = Readonly<Record<string, string>>;

// ---------------------------------------------------------------------------
// Encoding

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  try {
    const binary = atob(padded);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("Expected hex text.");
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => Number.parseInt(h, 16));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** JSON with object keys sorted, so the same payload always signs to the same key. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Signing (issuer side: the private key never ships in the app)

/** The public key, as hex, for a 32-byte Ed25519 private key given as hex. */
export function publicKeyFor(privateKeyHex: string): string {
  return toHex(ed25519.getPublicKey(fromHex(privateKeyHex)));
}

function sign(prefix: string, payload: unknown, privateKeyHex: string): string {
  const body = toBase64Url(encoder.encode(canonicalJson(payload)));
  const signature = ed25519.sign(encoder.encode(`${prefix}.${body}`), fromHex(privateKeyHex));
  return `${prefix}.${body}.${toBase64Url(signature)}`;
}

/** Signs a licence payload into a TKW1 key. */
export function signKey(payload: LicencePayload, privateKeyHex: string): string {
  return sign(KEY_PREFIX, payload, privateKeyHex);
}

// ---------------------------------------------------------------------------
// Verifying

type Opened = { ok: true; payload: Record<string, unknown> } | { ok: false; problem: KeyProblem };

function open(prefix: string, text: string, publicKeys: PublicKeys, nowSeconds: number): Opened {
  const parts = text.trim().split(".");
  if (parts.length !== 3 || parts[0] !== prefix) return { ok: false, problem: "malformed" };
  const [, body, sig] = parts as [string, string, string];
  const bodyBytes = fromBase64Url(body);
  const sigBytes = fromBase64Url(sig);
  if (!bodyBytes || !sigBytes || sigBytes.length !== 64) return { ok: false, problem: "malformed" };

  let payload: unknown;
  try {
    payload = JSON.parse(decoder.decode(bodyBytes));
  } catch {
    return { ok: false, problem: "malformed" };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, problem: "malformed" };
  }
  const fields = payload as Record<string, unknown>;
  if (fields.v !== 1 || typeof fields.kid !== "string" || typeof fields.iat !== "number") {
    return { ok: false, problem: "malformed" };
  }

  const publicKey = Object.hasOwn(publicKeys, fields.kid) ? publicKeys[fields.kid] : undefined;
  if (!publicKey) return { ok: false, problem: "unknown_kid" };

  let valid = false;
  try {
    valid = ed25519.verify(sigBytes, encoder.encode(`${prefix}.${body}`), fromHex(publicKey));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, problem: "bad_signature" };

  if (fields.iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS)
    return { ok: false, problem: "issued_in_future" };
  return { ok: true, payload: fields };
}

function isLicencePayload(p: Record<string, unknown>): p is LicencePayload {
  const quotas = p.quotas;
  return (
    typeof p.lid === "string" &&
    (p.edition === "registered" || p.edition === "paid") &&
    Array.isArray(p.features) &&
    p.features.every((f) => typeof f === "string") &&
    quotas !== null &&
    typeof quotas === "object" &&
    !Array.isArray(quotas) &&
    Object.values(quotas).every((n) => Number.isInteger(n)) &&
    typeof p.email === "string" &&
    typeof p.name === "string" &&
    (p.updatesUntil === null || typeof p.updatesUntil === "number") &&
    (p.order === null || typeof p.order === "string")
  );
}

const nowInSeconds = () => Math.floor(Date.now() / 1000);

/** Checks a pasted licence key offline. */
export function verifyKey(
  text: string,
  publicKeys: PublicKeys = PUBLIC_KEYS,
  nowSeconds: number = nowInSeconds(),
): KeyCheck {
  const opened = open(KEY_PREFIX, text, publicKeys, nowSeconds);
  if (!opened.ok)
    return { ok: false, problem: opened.problem, message: KEY_MESSAGES[opened.problem] };
  if (!isLicencePayload(opened.payload)) {
    return { ok: false, problem: "malformed", message: KEY_MESSAGES.malformed };
  }
  const payload = opened.payload;
  const features = payload.features.filter((f): f is Feature =>
    (FEATURES as readonly string[]).includes(f),
  );
  return { ok: true, licence: { ...payload, features } };
}

/** Whether a build released at `buildSeconds` (Unix seconds) is covered by the key's updates. */
export function coversBuild(licence: Pick<Licence, "updatesUntil">, buildSeconds: number): boolean {
  return licence.updatesUntil === null || buildSeconds <= licence.updatesUntil;
}

// ---------------------------------------------------------------------------
// Refund list

export type RefundListPayload = {
  v: 1;
  kid: string;
  /** When the list was made, Unix seconds. */
  iat: number;
  /** Licence ids refunded or revoked. */
  revoked: string[];
};

export type RefundListCheck =
  { ok: true; iat: number; revoked: ReadonlySet<string> } | { ok: false; problem: KeyProblem };

/** Signs a refund list into a TKWR1 document. */
export function signRefundList(payload: RefundListPayload, privateKeyHex: string): string {
  return sign(REFUND_LIST_PREFIX, payload, privateKeyHex);
}

/** Checks a downloaded refund list. A list that fails is ignored: it never locks anything. */
export function verifyRefundList(
  text: string,
  publicKeys: PublicKeys = PUBLIC_KEYS,
  nowSeconds: number = nowInSeconds(),
): RefundListCheck {
  const opened = open(REFUND_LIST_PREFIX, text, publicKeys, nowSeconds);
  if (!opened.ok) return opened;
  const { revoked, iat } = opened.payload;
  if (!Array.isArray(revoked) || !revoked.every((l) => typeof l === "string")) {
    return { ok: false, problem: "malformed" };
  }
  return { ok: true, iat: iat as number, revoked: new Set(revoked) };
}
