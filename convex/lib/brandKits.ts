import { type Brand, brandProblem, isBrandFile } from "@takewon/automation-core";
import type { Infer } from "convex/values";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { brandKitValidator } from "../tables/validators";
import { checkedMusic, checkFile, goneMessage } from "./brand";
import { membersOf } from "./members";
import { checkedSpelling } from "./spelling";

/**
 * Brand kits: what a team, one of its clients, or one person on it looks and sounds like.
 *
 * A team has one kit, each client may have its own, and so may each person on the team.
 * A client's or a person's kit holds only what is different: anything it leaves out comes
 * from the team's kit (`resolveBrandKit`). Steps, the agent, MCP and the Brand page all
 * read the finished kit from that one function, so none of them can disagree.
 *
 * A person's kit is used only for work they pick "Brand: Me" for, never for team or client
 * work, and it belongs to the one team it was made in. It also says who they are on
 * camera (name, title, headshot), which lower thirds use.
 *
 * Kits live in `brandKits`: one row for the team, one for each client and one for each
 * person that has its own. Without a row a kit is empty; the first save makes the row.
 */
export type BrandKit = Infer<typeof brandKitValidator>;
export type MusicTrack = { name: string; file: string };

/** Where a finished kit's setting came from. */
export type KitSource = "client" | "person" | "team";

/** Whose kit a row is: the team's (both null), a client's, or one person's. */
export type KitOwner = { clientId: Id<"clients"> | null; userId: string | null };
export const TEAM_OWNER: KitOwner = { clientId: null, userId: null };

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
  "kits.captions",
  "kits.titles",
] as const;
export type KitPath = (typeof KIT_PATHS)[number];

/** How each setting is checked: as a file (an upload or an address), a colour or a font. */
const KIND_OF: Record<KitPath, "logo" | "card" | "intro" | "outro" | "color" | "font" | "kit"> = {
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
  "kits.captions": "kit",
  "kits.titles": "kit",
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
  "kits.captions": "caption kit",
  "kits.titles": "titles kit",
};

/** The most extra colours a kit keeps beside its four named ones. */
export const MAX_EXTRA_COLORS = 4;

/** The longest name or title a person's lower third holds. */
export const MAX_PERSON_TEXT = 60;

/** Who a person is on camera, from their kit. */
export type PersonOnCamera = NonNullable<BrandKit["person"]>;

export function kitValue(kit: BrandKit, path: KitPath): string | undefined {
  const [group, key] = path.split(".") as [string, string | undefined];
  if (!key) return (kit as Record<string, unknown>)[group] as string | undefined;
  const inner = (kit as Record<string, Record<string, unknown> | undefined>)[group];
  const value = inner?.[key];
  return typeof value === "string" && value ? value : undefined;
}

export function withValue(kit: BrandKit, path: KitPath, value: string | undefined): BrandKit {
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

/** The kit row for a team, one of its clients or one person on it, if it has one yet. */
export async function kitRow(
  ctx: QueryCtx,
  organizationId: string,
  owner: KitOwner,
): Promise<Doc<"brandKits"> | null> {
  return await ctx.db
    .query("brandKits")
    .withIndex("by_organization_client_and_user", (q) =>
      q
        .eq("organizationId", organizationId)
        .eq("clientId", owner.clientId ?? undefined)
        .eq("userId", owner.userId ?? undefined),
    )
    .first();
}

/** The team's own kit, as saved. Empty until the team saves one. */
/** The team's words to spell right (lib/spelling.ts), for a job sent to the toolkit. */
export async function teamSpelling(ctx: QueryCtx, organizationId: string): Promise<string[]> {
  return (await teamKit(ctx, organizationId)).spelling ?? [];
}

export async function teamKit(ctx: QueryCtx, organizationId: string): Promise<BrandKit> {
  return (await kitRow(ctx, organizationId, TEAM_OWNER))?.kit ?? {};
}

/** A client's own kit, as saved: only what the client sets. */
export async function clientKit(ctx: QueryCtx, client: Doc<"clients">): Promise<BrandKit> {
  return (
    (await kitRow(ctx, client.organizationId, { clientId: client._id, userId: null }))?.kit ?? {}
  );
}

/** One person's own kit on a team, as saved: only what they set. */
export async function personKit(
  ctx: QueryCtx,
  organizationId: string,
  userId: string,
): Promise<BrandKit> {
  return (await kitRow(ctx, organizationId, { clientId: null, userId }))?.kit ?? {};
}

export type FinishedKit = {
  kit: BrandKit;
  /** Where each setting that is set came from. */
  sources: Partial<Record<KitPath | "music", KitSource>>;
  music: MusicTrack[];
};

/**
 * A client's or a person's kit on top of its team's: each setting it has wins; music is
 * whole. Who a person is on camera comes only from their own kit.
 */
export function stackKits(
  team: BrandKit,
  top: BrandKit | null,
  from: Exclude<KitSource, "team"> = "client",
): FinishedKit {
  let kit: BrandKit = {};
  const sources: FinishedKit["sources"] = {};
  for (const path of KIT_PATHS) {
    const own = top ? kitValue(top, path) : undefined;
    const value = own ?? kitValue(team, path);
    if (!value) continue;
    kit = withValue(kit, path, value);
    sources[path] = own ? from : "team";
  }
  const extra = top?.colors?.extra?.length ? top.colors.extra : team.colors?.extra;
  if (extra?.length) kit = { ...kit, colors: { ...kit.colors, extra } };
  // The top kit's music, when it has any, replaces the team's library.
  const music = top?.music?.length ? top.music : (team.music ?? []);
  if (music.length > 0) {
    kit = { ...kit, music };
    sources.music = top?.music?.length ? from : "team";
  }
  if (from === "person" && top?.person) kit = { ...kit, person: top.person };
  return { kit, sources, music };
}

/**
 * The finished kit for a piece of work: for a client, the client's kit on top of the
 * team's; for "Brand: Me", that person's kit on top of the team's; otherwise the team's.
 * A person's kit never joins a client's work, and a client of another team is ignored.
 */
export async function resolveBrandKit(
  ctx: QueryCtx,
  args: {
    organizationId: string;
    clientId?: Id<"clients"> | null;
    asUserId?: string | null;
  },
): Promise<FinishedKit> {
  const team = await teamKit(ctx, args.organizationId);
  if (args.clientId) {
    const client = await ctx.db.get(args.clientId);
    const own = client && client.organizationId === args.organizationId ? client : null;
    return stackKits(team, own ? await clientKit(ctx, own) : null);
  }
  if (args.asUserId) {
    return stackKits(team, await personKit(ctx, args.organizationId, args.asUserId), "person");
  }
  return stackKits(team, null);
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
    // A library pick is checked against the team's library by the caller (kitPicks.ts).
    if (kind === "kit") {
      kit = withValue(kit, path, value);
      continue;
    }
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
  const spelling = checkedSpelling(input.spelling);
  if (spelling.length > 0) kit = { ...kit, spelling };
  if (input.person) {
    const person = await checkedPerson(ctx, organizationId, input.person, saved.person);
    if (person) kit = { ...kit, person };
  }
  return kit;
}

/** Who a person is on camera, as saved: a short name and title, and a headshot upload. */
async function checkedPerson(
  ctx: MutationCtx,
  organizationId: string,
  input: PersonOnCamera,
  saved: PersonOnCamera | undefined,
): Promise<PersonOnCamera | null> {
  const person: PersonOnCamera = {};
  for (const [key, words] of [
    ["name", "name"],
    ["title", "title"],
  ] as const) {
    const value = input[key]?.trim().replace(/\s+/g, " ");
    if (!value) continue;
    if (value.length > MAX_PERSON_TEXT) {
      throw invalid(`Keep the ${words} to ${MAX_PERSON_TEXT} characters.`);
    }
    person[key] = value;
  }
  const headshot = input.headshot?.trim();
  if (headshot) {
    const problem = brandProblem("logo", headshot);
    if (problem) throw invalid(`The headshot: ${problem}`);
    await checkFile(ctx, organizationId, "logo", headshot, {
      saved: saved?.headshot === headshot,
      missing: goneMessage("headshot"),
    });
    person.headshot = headshot;
  }
  return Object.keys(person).length > 0 ? person : null;
}

/** Saves a team's, a client's or a person's kit, replacing what was there. */
export async function writeKit(
  ctx: MutationCtx,
  organizationId: string,
  owner: KitOwner,
  kit: BrandKit,
  userId: string,
): Promise<void> {
  const row = await kitRow(ctx, organizationId, owner);
  const fields = { kit, updatedAt: Date.now(), updatedBy: userId };
  if (row) await ctx.db.replace(row._id, { ...row, ...fields });
  else {
    await ctx.db.insert("brandKits", {
      organizationId,
      ...(owner.clientId ? { clientId: owner.clientId } : {}),
      ...(owner.userId ? { userId: owner.userId } : {}),
      ...fields,
    });
  }
}

/** Every upload a kit points at, with the brand file it is used as. */
export function kitFiles(
  kit: BrandKit,
): { value: string; as: "logo" | "card" | "intro" | "outro" | "music" }[] {
  const files: { value: string; as: "logo" | "card" | "intro" | "outro" | "music" }[] = [];
  for (const path of KIT_PATHS) {
    const kind = KIND_OF[path];
    const value = kitValue(kit, path);
    if (value && kind !== "color" && kind !== "font" && kind !== "kit") {
      files.push({ value, as: kind });
    }
  }
  for (const track of kit.music ?? []) files.push({ value: track.file, as: "music" });
  if (kit.person?.headshot) files.push({ value: kit.person.headshot, as: "logo" });
  return files;
}

/** Every kit row on a team: its own, its clients' and its people's. */
export async function teamKitRows(ctx: QueryCtx, organizationId: string) {
  return await ctx.db
    .query("brandKits")
    .withIndex("by_organization_client_and_user", (q) => q.eq("organizationId", organizationId))
    .take(1000);
}

/**
 * Who a person is on camera for their lower thirds: the name, title and headshot in their
 * own kit on this team, or else their account name and the title on their profile.
 */
export async function personOnCamera(
  ctx: QueryCtx,
  organizationId: string,
  userId: string,
): Promise<{ name: string; title: string; headshot: string | null }> {
  const own = (await personKit(ctx, organizationId, userId)).person ?? {};
  const member = (await membersOf(ctx, organizationId)).find((each) => each.userId === userId);
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  return {
    name: own.name ?? member?.name ?? "",
    title: own.title ?? profile?.title ?? "",
    headshot: own.headshot ?? null,
  };
}
