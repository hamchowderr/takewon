/**
 * The licence service's refund list as it was when this version was released: the signed
 * TKWR1 text, or null. scripts/stamp-refund-list.mjs writes it in when a release is built
 * (the setup image, `pnpm deploy:backend`), so a key refunded before the release runs as
 * Community in it even on a copy that never goes online. Checked at run time like the
 * list the daily check keeps (convex/lib/plan.ts): a list that fails its signature is
 * ignored.
 */
export const RELEASE_REFUND_LIST: string | null = null;
