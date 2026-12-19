import { PRODUCT_NAME, type PartsPlan } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  action,
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type QueryCtx,
  query,
} from "../_generated/server";
import { memberOrCaller, requireMember } from "../lib/authz";
import { storageConnection } from "../lib/bucket";
import { placeOf } from "../lib/chatUploadPlaces";
import { decryptSecret } from "../lib/crypto";
import { signingSecretOf } from "../lib/slackApp";
import { embedEntity, presentEmbed, presentGone } from "../lib/slackApi";
import { slackSigned } from "../lib/slackSignature";
import { arrivedText, offerUploadPage, sayArrived } from "../lib/chatUploadPosts";
import { cancelUploadOf, finishReady, joinPartsOf, signPartsOf } from "../lib/uploads/parts";
import { sendPlanValidator } from "../lib/uploads/send";
import { startUploadAs } from "../lib/uploads/start";

/**
 * Upload pages for the chat apps. When someone wants to send the agent a video in Slack,
 * Discord, Telegram or Teams, the agent sends them a page instead of taking the file
 * through the chat app (each caps what a bot can fetch). The page opens inside the app
 * where the app allows it, and sends the file from their device straight to the team's
 * bucket, the same way the app's own uploads do: one link for a small file, parts for a
 * big one, so there is no size limit of ours. Then it joins the Library as that person's
 * upload, starts the upload automations, and the chat hears it arrived.
 *
 * The page needs no sign-in (a chat app's in-app browser has none): the link is the key.
 * It works for one person and one team, for an hour, and only its SHA-256 is stored.
 */

export const CHAT_UPLOAD_MINUTES = 60;
const MAX_FILES_PER_LINK = 20;

export const chatAppValidator = v.union(
  v.literal("slack"),
  v.literal("discord"),
  v.literal("telegram"),
  v.literal("teams_chat"),
);
export type ChatApp = Doc<"chatUploadLinks">["app"];

const GONE = "This upload link has run out. Ask the agent in your chat app for a new one.";

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The page's address for a token. A preview build behind Vercel's sign-in sets
 * VERCEL_PREVIEW_BYPASS_SECRET, so the page also opens inside a chat app's own window
 * (Telegram's pop-up), which is not signed in to Vercel. Never set on a live copy.
 */
export function uploadPageUrl(token: string): string {
  const page = `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}/upload/${token}`;
  const bypass = process.env.VERCEL_PREVIEW_BYPASS_SECRET?.trim();
  if (!bypass) return page;
  const query = new URLSearchParams({
    "x-vercel-protection-bypass": bypass,
    "x-vercel-set-bypass-cookie": "samesitenone",
  });
  return `${page}?${query}`;
}

async function linkOf(ctx: QueryCtx, token: string): Promise<Doc<"chatUploadLinks"> | null> {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  return await ctx.db
    .query("chatUploadLinks")
    .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
}

/**
 * A new upload page for the person asking, in the team they have open, posted in the chat
 * they asked in. The agent calls this as that person. `chatRef` is the agent server's id
 * for that chat (see lib/chatUploadPlaces.ts): it says which app, and where the button
 * goes and where "got it" is said once a file arrives.
 */
export const makeLink = mutation({
  args: { organizationId: v.string(), chatRef: v.string() },
  returns: v.object({ url: v.string(), expiresAt: v.number(), app: chatAppValidator }),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const place = placeOf(args.chatRef);
    if (!place) {
      throw new ConvexError({
        code: "invalid_input",
        message: "Upload pages are for Slack, Discord, Telegram and Teams chats.",
      });
    }
    const connection = await storageConnection(ctx, args.organizationId);
    if (!connection?.storage) {
      throw new ConvexError({
        code: "no_storage",
        message: "The team has no toolkit connected yet, so there is nowhere for files to go.",
      });
    }
    const token = newToken();
    const now = Date.now();
    const expiresAt = now + CHAT_UPLOAD_MINUTES * 60_000;
    const linkId = await ctx.db.insert("chatUploadLinks", {
      tokenHash: await sha256Hex(token),
      organizationId: args.organizationId,
      userId,
      app: place.app,
      chatRef: args.chatRef.slice(0, 500),
      createdAt: now,
      expiresAt,
      uploadIds: [],
    });
    const url = uploadPageUrl(token);
    await ctx.scheduler.runAfter(0, internal.review.chatUploads.offer, { linkId, url });
    return { url, expiresAt, app: place.app };
  },
});

/** Posts the page's button in the chat (lib/chatUploadPosts.ts). */
export const offer = internalAction({
  args: { linkId: v.id("chatUploadLinks"), url: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const link = await ctx.runQuery(internal.review.chatUploads.linkById, { linkId: args.linkId });
    const place = link?.chatRef ? placeOf(link.chatRef) : null;
    if (!link || !place) return null;
    const posted = await offerUploadPage(ctx, {
      organizationId: link.organizationId,
      place,
      url: args.url,
      linkId: link._id,
      minutes: CHAT_UPLOAD_MINUTES,
      ...(place.app === "discord" && !place.inThread
        ? {
            discordActivity: await ctx.runQuery(
              internal.integrations.discordActivity.usesActivity,
              {
                organizationId: link.organizationId,
              },
            ),
          }
        : {}),
    });
    if (!posted) console.warn(`The ${place.app} chat did not take an upload page.`);
    return null;
  },
});

export const linkById = internalQuery({
  args: { linkId: v.id("chatUploadLinks") },
  handler: async (ctx, args) => await ctx.db.get(args.linkId),
});

const fileOut = v.object({
  uploadId: v.id("uploads"),
  fileName: v.string(),
  size: v.number(),
  ready: v.boolean(),
  shortId: v.union(v.null(), v.string()),
});

/** What the upload page shows: whose it is, for how long, and what was sent so far. */
export const about = query({
  args: { token: v.string() },
  returns: v.union(
    v.object({ state: v.literal("missing") }),
    v.object({ state: v.literal("expired") }),
    v.object({
      state: v.literal("open"),
      teamName: v.string(),
      personName: v.string(),
      app: chatAppValidator,
      expiresAt: v.number(),
      files: v.array(fileOut),
    }),
  ),
  handler: async (ctx, args) => {
    const link = await linkOf(ctx, args.token);
    if (!link) return { state: "missing" as const };
    if (link.expiresAt <= Date.now()) return { state: "expired" as const };
    const team = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "organization",
      where: [{ field: "_id", value: link.organizationId }],
    })) as { name?: string } | null;
    const person = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "_id", value: link.userId }],
    })) as { name?: string } | null;
    const files = [];
    for (const uploadId of link.uploadIds) {
      const upload = await ctx.db.get(uploadId);
      if (!upload) continue;
      const item = await ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
        .first();
      files.push({
        uploadId,
        fileName: upload.fileName,
        size: upload.size,
        ready: upload.status === "ready",
        shortId: item?.shortId ?? null,
      });
    }
    return {
      state: "open" as const,
      teamName: team?.name ?? "your team",
      personName: person?.name ?? "",
      app: link.app,
      expiresAt: link.expiresAt,
      files,
    };
  },
});

/** The open link behind a token, or an error the page can show. */
export const openLink = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await linkOf(ctx, args.token);
    if (!link || link.expiresAt <= Date.now()) {
      throw new ConvexError({ code: "expired", message: GONE });
    }
    return link;
  },
});

/** An upload sent through this link, for the actions below. */
export const uploadOfLink = internalQuery({
  args: { token: v.string(), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const link = await linkOf(ctx, args.token);
    if (!link || link.expiresAt <= Date.now()) {
      throw new ConvexError({ code: "expired", message: GONE });
    }
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || !link.uploadIds.includes(args.uploadId)) {
      throw new ConvexError({ code: "not_found", message: "That file was not sent from here." });
    }
    return upload;
  },
});

export const addUpload = internalMutation({
  args: { linkId: v.id("chatUploadLinks"), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const link = await ctx.db.get(args.linkId);
    if (!link) return;
    await ctx.db.patch(args.linkId, { uploadIds: [...link.uploadIds, args.uploadId] });
  },
});

async function loadFor(ctx: ActionCtx, token: string, uploadId: Id<"uploads">) {
  return await ctx.runQuery(internal.review.chatUploads.uploadOfLink, { token, uploadId });
}

/** Starts sending one file from the page: a link for a small file, or the plan for parts. */
export const start = action({
  args: {
    token: v.string(),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
  },
  returns: v.object({ uploadId: v.id("uploads"), ...sendPlanValidator }),
  handler: async (
    ctx,
    args,
  ): Promise<{ uploadId: Id<"uploads">; uploadUrl: string | null; parts: PartsPlan | null }> => {
    const link: Doc<"chatUploadLinks"> = await ctx.runQuery(internal.review.chatUploads.openLink, {
      token: args.token,
    });
    if (link.uploadIds.length >= MAX_FILES_PER_LINK) {
      throw new ConvexError({
        code: "too_many",
        message: `One link takes up to ${MAX_FILES_PER_LINK} files. Ask the agent for a new one.`,
      });
    }
    // The person must still be on the team.
    const stillMember: boolean = await ctx.runQuery(internal.review.chatUploads.isMember, {
      organizationId: link.organizationId,
      userId: link.userId,
    });
    if (!stillMember) throw new ConvexError({ code: "forbidden", message: GONE });
    const started = await startUploadAs(ctx, {
      organizationId: link.organizationId,
      userId: link.userId,
      fileName: args.fileName,
      contentType: args.contentType,
      size: args.size,
      source: link.app,
    });
    await ctx.runMutation(internal.review.chatUploads.addUpload, {
      linkId: link._id,
      uploadId: started.uploadId,
    });
    return started;
  },
});

export const isMember = internalQuery({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    return role !== null;
  },
});

export const signParts = action({
  args: { token: v.string(), uploadId: v.id("uploads"), partNumbers: v.array(v.number()) },
  returns: v.array(v.object({ partNumber: v.number(), url: v.string() })),
  handler: async (ctx, args): Promise<{ partNumber: number; url: string }[]> => {
    return await signPartsOf(ctx, await loadFor(ctx, args.token, args.uploadId), args.partNumbers);
  },
});

export const completeParts = action({
  args: {
    token: v.string(),
    uploadId: v.id("uploads"),
    parts: v.array(v.object({ partNumber: v.number(), etag: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await joinPartsOf(ctx, await loadFor(ctx, args.token, args.uploadId), args.parts);
    return null;
  },
});

export const cancel = action({
  args: { token: v.string(), uploadId: v.id("uploads") },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await cancelUploadOf(ctx, await loadFor(ctx, args.token, args.uploadId));
    return null;
  },
});

/** The file is in: it joins the Library, and the chat it was asked for in hears so. */
export const finish = mutation({
  args: { token: v.string(), uploadId: v.id("uploads") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const link = await linkOf(ctx, args.token);
    if (!link || link.expiresAt <= Date.now()) {
      throw new ConvexError({ code: "expired", message: GONE });
    }
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || !link.uploadIds.includes(args.uploadId)) {
      throw new ConvexError({ code: "not_found", message: "That file was not sent from here." });
    }
    if (upload.status === "ready") return null;
    // As the person the link is for, who must still be on the team.
    await memberOrCaller(ctx, link.organizationId, {
      organizationId: link.organizationId,
      userId: link.userId,
    });
    await finishReady(ctx, upload);
    if (link.chatRef) {
      await ctx.scheduler.runAfter(0, internal.review.chatUploads.tellChat, {
        linkId: link._id,
        uploadId: args.uploadId,
      });
    }
    return null;
  },
});

export const arrived = internalQuery({
  args: { linkId: v.id("chatUploadLinks"), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const link = await ctx.db.get(args.linkId);
    const upload = await ctx.db.get(args.uploadId);
    if (!link?.chatRef || !upload) return null;
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    return {
      organizationId: link.organizationId,
      chatRef: link.chatRef,
      fileName: upload.fileName,
      shortId: item?.shortId ?? null,
      libraryPath: item ? `/library/${item._id}` : null,
    };
  },
});

/** Says in the chat the page came from that a file arrived. Best effort. */
export const tellChat = internalAction({
  args: { linkId: v.id("chatUploadLinks"), uploadId: v.id("uploads") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const found = await ctx.runQuery(internal.review.chatUploads.arrived, args);
    const place = found ? placeOf(found.chatRef) : null;
    if (!found || !place) return null;
    const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
    await sayArrived(ctx, {
      organizationId: found.organizationId,
      place,
      text: arrivedText(place.app, {
        fileName: found.fileName,
        shortId: found.shortId,
        libraryUrl: found.libraryPath && site ? `${site}${found.libraryPath}` : null,
      }),
    });
    return null;
  },
});

/** Drops upload links that ran out a day ago or more (cron). */
export const sweep = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("chatUploadLinks")
      .withIndex("by_expires", (q) => q.lt("expiresAt", Date.now() - 24 * 60 * 60 * 1000))
      .take(200);
    for (const link of old) await ctx.db.delete(link._id);
    return old.length;
  },
});

/** The link a page address is for, when it is still open, for Slack's side panel. */
export const linkOfUrl = internalQuery({
  args: { url: v.string() },
  handler: async (ctx, args) => {
    const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
    const prefix = `${site}/upload/`;
    if (!site || !args.url.startsWith(prefix)) return null;
    const link = await linkOf(ctx, args.url.slice(prefix.length).split(/[?#]/)[0] ?? "");
    if (!link || link.expiresAt <= Date.now()) return null;
    return link;
  },
});

/**
 * Someone opened the upload page's card in Slack: Slack asks what to show in its side
 * panel, and is given the page itself. Checked with the workspace's own signing secret;
 * the page must be one of this workspace's team's. Returns the HTTP status for Slack.
 */
export const takeEntityDetails = internalAction({
  args: { body: v.string(), timestamp: v.string(), signature: v.string(), now: v.number() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    let parsed: {
      team_id?: string;
      event?: { type?: string; trigger_id?: string; entity_url?: string; link?: { url?: string } };
    };
    try {
      parsed = JSON.parse(args.body);
    } catch {
      return 400;
    }
    const event = parsed.event;
    if (event?.type !== "entity_details_requested" || !parsed.team_id) return 200;
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slack.bySlackTeam,
      { slackTeamId: parsed.team_id },
    );
    if (!connection) return 404;
    const secret = await signingSecretOf(connection);
    if (!(await slackSigned(secret, args))) return 401;
    const url = event.entity_url ?? event.link?.url ?? "";
    const triggerId = event.trigger_id;
    if (!triggerId) return 200;
    const token = await decryptSecret(connection.botTokenCipher);
    const link: Doc<"chatUploadLinks"> | null = await ctx.runQuery(
      internal.review.chatUploads.linkOfUrl,
      {
        url,
      },
    );
    if (!link || link.organizationId !== connection.organizationId) {
      await presentGone(token, triggerId, GONE);
      return 200;
    }
    await presentEmbed(
      token,
      triggerId,
      embedEntity({
        url,
        id: link._id,
        title: `Send files to ${PRODUCT_NAME}`,
        product: PRODUCT_NAME,
      }),
    );
    return 200;
  },
});
