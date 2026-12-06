/**
 * When this version of takewon was released, in Unix seconds: the time of the commit it
 * was built from. scripts/stamp-build-date.mjs writes it in when a release is built (the
 * setup image, `pnpm deploy:backend`). null in a clone: code run as it is checked out is
 * never locked by a key's update period.
 */
export const BUILD_DATE: number | null = null;
