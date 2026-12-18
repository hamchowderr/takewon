import {
  pexelsHits,
  pexelsSearchUrl,
  pixabayHits,
  pixabaySearchUrl,
  STOCK_SITE_NAMES,
  type StockHit,
  type StockSite,
  stockQuery,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx, type QueryCtx } from "../../_generated/server";
import { decryptSecret } from "../crypto";
import { getEdition } from "../edition";

export type KeyState = "built-in" | "team" | "none";

export function builtInKey(site: StockSite): string | undefined {
  const value = site === "pixabay" ? process.env.PIXABAY_API_KEY : process.env.PEXELS_API_KEY;
  return value && value.trim() ? value.trim() : undefined;
}

export async function keysRow(ctx: QueryCtx, organizationId: string) {
  return await ctx.db
    .query("stockKeys")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
}

/** Checks a stock key with one search; null when it works, else what is wrong. */
export async function keyProblem(site: StockSite, key: string): Promise<string | null> {
  try {
    const response =
      site === "pixabay"
        ? await fetch(pixabaySearchUrl(key, "nature", false), {
            signal: AbortSignal.timeout(15_000),
          })
        : await fetch(pexelsSearchUrl("nature", false), {
            headers: { authorization: key },
            signal: AbortSignal.timeout(15_000),
          });
    if (response.ok) return null;
    return response.status === 400 || response.status === 401 || response.status === 403
      ? `${STOCK_SITE_NAMES[site]} did not accept this key. Copy it again from your account.`
      : `${STOCK_SITE_NAMES[site]} could not be reached. Try again in a minute.`;
  } catch {
    return `${STOCK_SITE_NAMES[site]} could not be reached. Try again in a minute.`;
  }
}

/**
 * The stock keys a team's runs search with: the team's own first, then the built-in ones.
 * The hosted app uses only the built-in ones.
 */
export async function stockKeysFor(
  ctx: ActionCtx,
  organizationId: string,
): Promise<Partial<Record<StockSite, string>>> {
  const saved =
    getEdition() === "hosted"
      ? { pixabay: null, pexels: null }
      : await ctx.runQuery(internal.library.broll.teamKeys, { organizationId });
  const keys: Partial<Record<StockSite, string>> = {};
  for (const site of ["pixabay", "pexels"] as const) {
    const own = saved[site];
    if (own) {
      try {
        keys[site] = await decryptSecret(own);
        continue;
      } catch {
        // Fall back to the built-in key below.
      }
    }
    const builtIn = builtInKey(site);
    if (builtIn) keys[site] = builtIn;
  }
  return keys;
}

export const hitValidator = v.object({
  id: v.string(),
  url: v.string(),
  thumbnail: v.string(),
  page: v.string(),
  by: v.string(),
  title: v.string(),
  duration: v.number(),
  width: v.number(),
  height: v.number(),
});

export async function searchStock(
  ctx: ActionCtx,
  site: StockSite,
  key: string,
  words: string,
  tall: boolean,
): Promise<StockHit[]> {
  const query = `${stockQuery(words)}${tall ? " |tall" : ""}`;
  const kept = await ctx.runQuery(internal.library.broll.keptSearch, { site, query });
  if (kept) return kept;
  let hits: StockHit[] = [];
  try {
    const response =
      site === "pixabay"
        ? await fetch(pixabaySearchUrl(key, words, tall), { signal: AbortSignal.timeout(15_000) })
        : await fetch(pexelsSearchUrl(words, tall), {
            headers: { authorization: key },
            signal: AbortSignal.timeout(15_000),
          });
    if (!response.ok) return [];
    const answer = await response.json();
    hits = site === "pixabay" ? pixabayHits(answer) : pexelsHits(answer);
  } catch {
    return [];
  }
  await ctx.runMutation(internal.library.broll.keepSearch, { site, query, hits });
  return hits;
}
