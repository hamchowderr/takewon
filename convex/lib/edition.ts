/**
 * One codebase, two editions.
 * - self-hosted: the owner runs their own copy with their own toolkit and keys. No credits.
 * - hosted: many customers on one deployment, each on their own domain, paying in credits.
 * Set with `npx convex env set TAKEWON_EDITION hosted`. Defaults to self-hosted.
 */
export type Edition = "self-hosted" | "hosted";

export function getEdition(): Edition {
  return process.env.TAKEWON_EDITION === "hosted" ? "hosted" : "self-hosted";
}

/**
 * A toolkit's host, the part that says which server it is. The scheme is left out on
 * purpose: the same server saved once as http:// and once as https:// is still the one
 * server, and a team on it must not be told it runs its own (Chowderr's own team was).
 */
function host(address: string): string {
  try {
    const url = new URL(address.trim());
    const defaultPort = url.port === "" || url.port === "80" || url.port === "443";
    return (defaultPort ? url.hostname : url.host).toLowerCase();
  } catch {
    return address
      .trim()
      .replace(/^[a-z]+:\/\//i, "")
      .replace(/\/.*$/, "")
      .toLowerCase();
  }
}

/** Whether two toolkit addresses are the same server. */
export function sameToolkit(a: string, b: string): boolean {
  return host(a) === host(b);
}

/**
 * Whether a team's toolkit is one the operator runs for customers, rather than the team's
 * own: the address in HOSTED_TOOLKIT_URL (`npx convex env set HOSTED_TOOLKIT_URL https://...`).
 * On the hosted edition without that address set, every toolkit counts as the operator's.
 * Such teams do not look after the toolkit, so its server load is not theirs to see. A
 * hosted team that points at its own toolkit looks after that one itself.
 */
export function onOperatorToolkit(baseUrl: string | null | undefined): boolean {
  const ours = process.env.HOSTED_TOOLKIT_URL?.trim();
  if (!ours) return getEdition() === "hosted";
  if (!baseUrl) return false;
  return sameToolkit(ours, baseUrl);
}
