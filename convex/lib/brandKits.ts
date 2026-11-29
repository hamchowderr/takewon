import { type Brand, brandProblem, isBrandFile } from "@takewon/automation-core";
import type { Infer } from "convex/values";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { brandKitValidator } from "../schema";
import { checkedMusic, checkFile, goneMessage } from "./brand";

/**
 * Brand kits: what a team, or one of its clients, looks and sounds like.
 *
 * A team has one kit, and each client may have its own. A client's kit holds only what is
 * different: anything it leaves out comes from the team's kit (`resolveBrandKit`). Steps,
 * the agent, MCP and the Brand page all read the finished kit from that one function, so
 * none of them can disagree.
 *
 * Kits live in `brandKits`. Before there were kits, a team kept its logo, colour, font,
 * card, intro, outro and music on `teamSettings`, and a client on its own row. Those are
 * still read for a team or client that has no kit row yet; the first save makes the row.
 */
export type BrandKit = Infer<typeof brandKitValidator>;
export type MusicTrack = { name: string; file: string };

/** Where a finished kit's setting came from. */
export type KitSource = "client" | "team";

/** Every single-value setting in a kit, by its path: "logos.full", "colors.primary", "card". */
export const KIT_PATHS = [
  "logos.full",
  "logos.mark",
  "logos.light",
  "logos.dark",
  "logos.watermark",
  "colors.primary",
  "colors.accent",
  "colors.background",
  "colors.text",
  "fonts.heading",
  "fonts.body",
  "fonts.captions",
  "card",
  "intro",
  "outro",
] as const;
export type KitPath = (typeof KIT_PATHS)[number];

/** How each setting is checked: as a file (an upload or an address), a colour or a font. */
const KIND_OF: Record<KitPath, "logo" | "card" | "intro" | "outro" | "color" | "font"> = {
  "logos.full": "logo",
  "logos.mark": "logo",
  "logos.light": "logo",
  "logos.dark": "logo",
  "logos.watermark": "logo",
  "colors.primary": "color",
  "colors.accent": "color",
  "colors.background": "color",
  "colors.text": "color",
  "fonts.heading": "font",
  "fonts.body": "font",
  "fonts.captions": "font",
  card: "card",
  intro: "intro",
  outro: "outro",
};

/** What each setting is called in a sentence, for saying which one is wrong or gone. */
export const KIT_WORDS: Record<KitPath, string> = {
  "logos.full": "logo",
  "logos.mark": "icon logo",
  "logos.light": "light logo",
  "logos.dark": "dark logo",
  "logos.watermark": "watermark",
  "colors.primary": "main colour",
  "colors.accent": "accent colour",
  "colors.background": "background colour",
  "colors.text": "text colour",
  "fonts.heading": "heading font",
  "fonts.body": "body font",
  "fonts.captions": "caption font",
  card: "card template",
  intro: "intro",
  outro: "outro",
};

/** The most extra colours a kit keeps beside its four named ones. */
export const MAX_EXTRA_COLORS = 4;

export function kitValue(kit: BrandKit, path: KitPath): string | undefined {
  const [group, key] = path.split(".") as [string, string | undefined];
  if (!key) return (kit as Record<string, unknown>)[group] as string | undefined;
  const inner = (kit as Record<string, Record<string, unknown> | undefined>)[group];
  const value = inner?.[key];
  return typeof value === "string" && value ? value : undefined;
}

function withValue(kit: BrandKit, path: KitPath, value: string | undefined): BrandKit {
  const [group, key] = path.split(".") as [string, string | undefined];
  const copy = { ...kit } as Record<string, unknown>;
  if (!key) {
    if (value) copy[group] = value;
    else delete copy[group];
    return copy as BrandKit;
  }
  const inner = { ...((copy[group] as Record<string, unknown> | undefined) ?? {}) };
  if (value) inner[key] = value;
  else delete inner[key];
  if (Object.keys(inner).length > 0) copy[group] = inner;
  else delete copy[group];
  return copy as BrandKit;
}

/** A kit made from the brand a team or client kept before there were kits. */
export function kitFromBrand(
  brand: Partial<Record<string, string | undefined>> | undefined,
  music: MusicTrack[] | undefined,
): BrandKit {
  let kit: BrandKit = {};
  if (brand?.logo) kit = withValue(kit, "logos.full", brand.logo);
  if (brand?.color) kit = withValue(kit, "colors.primary", brand.color);
  if (brand?.font) kit = withValue(kit, "fonts.heading", brand.font);
  for (const key of ["card", "intro", "outro"] as const) {
    if (brand?.[key]) kit = withValue(kit, key, brand[key]);
  }
  // Before the library there was one track, kept on the brand itself.
  const tracks = music ?? (brand?.music ? [{ name: "Background music", file: brand.music }] : []);
  if (tracks.length > 0) kit = { ...kit, music: tracks };
  return kit;
}

/**
 * The brand steps read: the logo, colour and font, the card, intro and outro, and the first
 * music track. Text on a video is a heading, so the heading font comes first.
 */
export function brandOfKit(kit: BrandKit): Brand {
  const brand: Brand = {};
  const logo = kitValue(kit, "logos.full") ?? kitValue(kit, "logos.mark");
  if (logo) brand.logo = logo;
  const color = kitValue(kit, "colors.primary");
  if (color) brand.color = color;
  const font = kitValue(kit, "fonts.heading") ?? kitValue(kit, "fonts.body");
  if (font) brand.font = font;
  for (const key of ["card", "intro", "outro"] as const) {
    const value = kitValue(kit, key);
    if (value) brand[key] = value;
  }
  const first = kit.music?.[0];
  if (first) brand.music = first.file;
  return brand;
}

/** The kit row for a team (no client) or for one of its clients, if it has one yet. */
export async function kitRow(
  ctx: QueryCtx,
  organizationId: string,
  clientId: Id<"clients"> | null,
): Promise<Doc<"brandKits"> | null> {
  return await ctx.db
    .query("brandKits")
    .withIndex("by_organization_and_client", (q) =>
      q.eq("organizationId", organizationId).eq("clientId", clientId ?? undefined),
    )
    .first();
}

/** The team's own kit, as saved: its kit row, or what it kept before there were kits. */
export async function teamKit(ctx: QueryCtx, organizationId: string): Promise<BrandKit> {
  const row = await kitRow(ctx, organizationId, null);
  if (row) return row.kit;
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return kitFromBrand(settings?.brand, settings?.music);
}

/** A client's own kit, as saved: only what the client sets. */
export async function clientKit(ctx: QueryCtx, client: Doc<"clients">): Promise<BrandKit> {
  const row = await kitRow(ctx, client.organizationId, client._id);
  if (row) return row.kit;
  return kitFromBrand(client.brand, client.music && client.music.length > 0 ? client.music : []);
}

export type FinishedKit = {
  kit: BrandKit;
  /** Where each setting that is set came from. */
  sources: Partial<Record<KitPath | "music", KitSource>>;
  music: MusicTrack[];
};

/** A client's kit on top of its team's: each setting the client has wins; music is whole. */
export function stackKits(team: BrandKit, client: BrandKit | null): FinishedKit {
  let kit: BrandKit = {};
  const sources: FinishedKit["sources"] = {};
  for (const path of KIT_PATHS) {
    const own = client ? kitValue(client, path) : undefined;
    const value = own ?? kitValue(team, path);
    if (!value) continue;
    kit = withValue(kit, path, value);
    sources[path] = own ? "client" : "team";
  }
  const extra = client?.colors?.extra?.length ? client.colors.extra : team.colors?.extra;
  if (extra?.length) kit = { ...kit, colors: { ...kit.colors, extra } };
  // A client's music, when it has any, replaces the team's library.
  const music = client?.music?.length ? client.music : (team.music ?? []);
  if (music.length > 0) {
    kit = { ...kit, music };
    sources.music = client?.music?.length ? "client" : "team";
  }
  return { kit, sources, music };
}

/**
 * The finished kit for work for the team, or for one of its clients: the client's kit on
 * top of the team's. A client of another team is ignored.
 */
export async function resolveBrandKit(
  ctx: QueryCtx,
  args: { organizationId: string; clientId?: Id<"clients"> | null },
): Promise<FinishedKit> {
  const team = await teamKit(ctx, args.organizationId);
  const client = args.clientId ? await ctx.db.get(args.clientId) : null;
  const own = client && client.organizationId === args.organizationId ? client : null;
  return stackKits(team, own ? await clientKit(ctx, own) : null);
}

const invalid = (message: string) => new ConvexError({ code: "invalid_input", message });

/**
 * A kit as it is saved: each setting trimmed and checked, empty ones left out, files that
 * were already saved kept even if their upload has since gone (the Brand page marks them).
 */
export async function checkedKit(
  ctx: MutationCtx,
  organizationId: string,
  input: BrandKit,
  saved: BrandKit = {},
): Promise<BrandKit> {
  let kit: BrandKit = {};
  for (const path of KIT_PATHS) {
    const value = kitValue(input, path)?.trim();
    if (!value) continue;
    const kind = KIND_OF[path];
    const problem = brandProblem(kind, value);
    if (problem) throw invalid(`The ${KIT_WORDS[path]}: ${problem}`);
    if (isBrandFile(kind)) {
      await checkFile(ctx, organizationId, kind, value, {
        saved: kitValue(saved, path) === value,
        missing: goneMessage(KIT_WORDS[path]),
      });
    }
    kit = withValue(kit, path, value);
  }
  const extra = (input.colors?.extra ?? []).map((color) => color.trim()).filter(Boolean);
  if (extra.length > MAX_EXTRA_COLORS) {
    throw invalid(`Keep up to ${MAX_EXTRA_COLORS} more colours.`);
  }
  for (const color of extra) {
    const problem = brandProblem("color", color);
    if (problem) throw invalid(`A colour: ${problem}`);
  }
  if (extra.length > 0) kit = { ...kit, colors: { ...kit.colors, extra } };
  if (input.music && input.music.length > 0) {
    kit = { ...kit, music: await checkedMusic(ctx, organizationId, input.music, saved.music) };
  }
  return kit;
}

/** Saves a team's (no client) or a client's kit, replacing what was there. */
export async function writeKit(
  ctx: MutationCtx,
  organizationId: string,
  clientId: Id<"clients"> | null,
  kit: BrandKit,
  userId: string,
): Promise<void> {
  const row = await kitRow(ctx, organizationId, clientId);
  const fields = { kit, updatedAt: Date.now(), updatedBy: userId };
  if (row) await ctx.db.replace(row._id, { ...row, ...fields });
  else {
    await ctx.db.insert("brandKits", {
      organizationId,
      ...(clientId ? { clientId } : {}),
      ...fields,
    });
  }
}

/**
 * A kit with the brand an older form sends (logo, colour, font, card, intro, outro and
 * music) put in: those settings are replaced, an empty one cleared, and every other part
 * of the kit kept.
 */
export function kitWithBrand(
  kit: BrandKit,
  brand: Partial<Record<string, string>>,
  music: MusicTrack[] | undefined,
): BrandKit {
  let next = kit;
  next = withValue(next, "logos.full", brand.logo);
  next = withValue(next, "colors.primary", brand.color);
  next = withValue(next, "fonts.heading", brand.font);
  for (const key of ["card", "intro", "outro"] as const) next = withValue(next, key, brand[key]);
  if (music) {
    next = { ...next, music };
    if (music.length === 0) delete next.music;
  }
  return next;
}

/** Every upload a kit points at, with the brand file it is used as. */
export function kitFiles(
  kit: BrandKit,
): { value: string; as: "logo" | "card" | "intro" | "outro" | "music" }[] {
  const files: { value: string; as: "logo" | "card" | "intro" | "outro" | "music" }[] = [];
  for (const path of KIT_PATHS) {
    const kind = KIND_OF[path];
    const value = kitValue(kit, path);
    if (value && kind !== "color" && kind !== "font") files.push({ value, as: kind });
  }
  for (const track of kit.music ?? []) files.push({ value: track.file, as: "music" });
  return files;
}

/** Every kit row on a team, its own and its clients'. */
export async function teamKitRows(ctx: QueryCtx, organizationId: string) {
  return await ctx.db
    .query("brandKits")
    .withIndex("by_organization_and_client", (q) => q.eq("organizationId", organizationId))
    .take(500);
}

/**
 * Saves the brand an older form or helper sends (logo, colour, font, card, intro, outro,
 * music) into the team's kit, keeping the kit's other parts. Checks nothing: call
 * `checkedBrand` and `checkedMusic` first.
 */
export async function saveTeamKitFromBrand(
  ctx: MutationCtx,
  organizationId: string,
  brand: Partial<Record<string, string>>,
  music: MusicTrack[] | undefined,
  userId: string,
): Promise<void> {
  const kit = kitWithBrand(await teamKit(ctx, organizationId), brand, music);
  await writeKit(ctx, organizationId, null, kit, userId);
}
