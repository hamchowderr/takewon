// HMAC-SHA256 signing and constant-time comparison, shared by every signed link, token and
// webhook check (Slack, Zoom, Dropbox, toSend, toolkit callbacks, news and unsubscribe links).
// Web Crypto runs in Convex's default runtime. No vendor ships a verifier we can use here:
// toSend's SDK has none and @slack/bolt's needs Node.

const encoder = new TextEncoder();

async function hmacBytes(secret: string, text: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

/** HMAC-SHA256 of the text under the secret, as lowercase hex. */
export async function hmacHex(secret: string, text: string): Promise<string> {
  return Array.from(await hmacBytes(secret, text), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** HMAC-SHA256 of the text under the secret, as unpadded base64url. */
export async function hmacBase64url(secret: string, text: string): Promise<string> {
  let binary = "";
  for (const byte of await hmacBytes(secret, text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Whether two strings are the same, taking as long whichever character differs, so the time
 * taken does not tell a caller how much of a secret or signature they guessed. Empty never
 * matches.
 */
export function sameSecret(given: string, kept: string): boolean {
  if (!given || !kept) return false;
  let differs = given.length === kept.length ? 0 : 1;
  for (let i = 0; i < kept.length; i++) {
    differs |= kept.charCodeAt(i) ^ given.charCodeAt(i % given.length);
  }
  return differs === 0;
}
