import { CAROUSEL_LAYOUT_IDS, type CarouselLayout } from "@takewon/step-catalog";
import {
  DRAFT_PLACES,
  EDIT_BROLL,
  EDIT_PACES,
  EDIT_SHAPES,
  EDIT_SOUNDS,
  STYLE_KINDS,
  type StyleKind,
} from "@takewon/style-library";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { ToolSaid } from "./mcp/types";
import { count, effectLink, site, storyboardLink, text } from "./mcpViews";
import type { McpTool } from "./mcpToolCall";

/** The tools for projects, storyboards, carousels, styles and help (lib/mcpToolsContent.ts). */
export const CONTENT_TOOLS: Record<string, McpTool> = {
  list_projects: async ({ ctx, organizationId, args }) => {
    return await ctx.runQuery(internal.mcp.mcp.projects, {
      organizationId,
      limit: count(args.limit, 20, 50),
    });
  },
  read_storyboard: async ({ project, board }) => {
    const id = project();
    const read = await board(id);
    const found = read.storyboard;
    return {
      project: read.project,
      has_storyboard: !!found,
      aspect: found?.aspect ?? null,
      length: found?.length ?? null,
      script: found?.script ?? null,
      takes: (found?.chapters ?? []).flatMap((chapter) =>
        chapter.takes.map((take) => ({ ...take, chapter: chapter.title })),
      ),
      address: storyboardLink(id),
    };
  },
  write_storyboard: async ({ ctx, organizationId, userId, args, project }) => {
    const id = project();
    const script = typeof args.script === "string" ? args.script : "";
    if (!script.trim()) throw new ToolSaid("script is needed: the storyboard's lines.");
    const aspect = text(args.aspect);
    const source = text(args.source);
    const written = await ctx.runMutation(internal.storyboards.storyboards.writeForProjectAs, {
      organizationId,
      userId,
      projectId: id,
      script,
      ...(aspect ? { aspect: aspect as "16:9" } : {}),
      ...(source ? { source } : {}),
    });
    return {
      chapters: written.chapters,
      takes: written.takes,
      started: written.started,
      address: storyboardLink(id),
    };
  },
  storyboard_from_upload: async ({ ctx, organizationId, userId, args, project }) => {
    const id = project();
    const file = text(args.file);
    if (!file) throw new ToolSaid("file is needed: the upload's short ID, like V12.");
    const [libraryItemId] = await ctx.runQuery(internal.mcp.mcp.libraryByShortId, {
      organizationId,
      shortIds: [file],
    });
    const added = await ctx.runMutation(internal.storyboards.storyboards.gatherUploadDraftAs, {
      organizationId,
      userId,
      projectId: id,
      libraryItemId: libraryItemId!,
    });
    return { ...added, address: storyboardLink(id) };
  },
  match_storyboard_takes: async ({ ctx, organizationId, userId, args, project, board }) => {
    const id = project();
    const shortIds = Array.isArray(args.files)
      ? args.files.filter((one): one is string => typeof one === "string" && !!one.trim())
      : [];
    if (shortIds.length === 0) {
      throw new ToolSaid("files is needed: the recordings' short IDs, like V12.");
    }
    const found = (await board(id)).storyboard;
    if (!found) throw new ToolSaid("This project has no storyboard yet. Write one first.");
    const libraryItemIds = await ctx.runQuery(internal.mcp.mcp.libraryByShortId, {
      organizationId,
      shortIds,
    });
    const result = await ctx.runAction(internal.storyboards.storyboardMatch.matchAs, {
      organizationId,
      userId,
      storyboardId: found.storyboardId as Id<"storyboards">,
      libraryItemIds,
      ...(args.replace === true ? { replace: true } : {}),
    });
    return {
      matched: result.matched,
      picked: result.picked,
      missing: result.missing,
      not_ready: result.notReady,
      address: storyboardLink(id),
    };
  },
  make_storyboard_video: async ({ ctx, organizationId, userId, args, project, board }) => {
    const id = project();
    const found = (await board(id)).storyboard;
    if (!found) throw new ToolSaid("This project has no storyboard yet. Write one first.");
    const chapter = text(args.chapter);
    let chapterId: string | undefined;
    if (chapter) {
      const wanted = chapter.toLowerCase();
      chapterId = found.chapters.find((one) => one.title.toLowerCase() === wanted)?.chapterId;
      if (!chapterId) throw new ToolSaid(`The storyboard has no chapter called ${chapter}.`);
    }
    const started = await ctx.runMutation(internal.storyboards.storyboardVideos.startAs, {
      organizationId,
      userId,
      storyboardId: found.storyboardId,
      ...(chapterId ? { chapterId } : {}),
    });
    return {
      takes: started.takes,
      skipped: started.skipped,
      plain: started.plain,
      address: storyboardLink(id),
    };
  },
  make_carousel: async ({ ctx, organizationId, userId, args }) => {
    const slides = text(args.slides);
    if (!slides) throw new ToolSaid("slides is needed: the slides written as text.");
    const from = text(args.from);
    const [fromItemId] = from
      ? await ctx.runQuery(internal.mcp.mcp.libraryByShortId, { organizationId, shortIds: [from] })
      : [];
    const layout = text(args.layout);
    const { jobId } = await ctx.runMutation(internal.style.carousels.makeAs, {
      organizationId,
      userId,
      slides,
      ...(layout && (CAROUSEL_LAYOUT_IDS as readonly string[]).includes(layout)
        ? { layout: layout as CarouselLayout }
        : {}),
      ...(args.size === "1:1" || args.size === "4:5" ? { size: args.size } : {}),
      ...(text(args.title) ? { title: text(args.title)! } : {}),
      ...(text(args.name) ? { name: text(args.name)! } : {}),
      ...(text(args.handle) ? { handle: text(args.handle)! } : {}),
      ...(fromItemId ? { fromItemId } : {}),
    });
    return { job_id: jobId, status: "drawing" };
  },
  check_carousel: async ({ ctx, organizationId, userId, args }) => {
    const jobId = text(args.job_id);
    if (!jobId) throw new ToolSaid("job_id is needed, as make_carousel gave it.");
    const progress = await ctx.runMutation(internal.style.carousels.progressAs, {
      organizationId,
      userId,
      jobId,
    });
    if (progress.status === "failed") return { status: "failed", error: progress.error };
    if (progress.status === "drawing") return { status: "drawing" };
    return {
      status: "done",
      files: progress.shortIds,
      address: `${site()}/library/${progress.itemId}`,
    };
  },
  search_styles: async ({ ctx, organizationId, userId, args }) => {
    const query = text(args.query);
    const kind = (STYLE_KINDS as readonly string[]).includes(String(args.kind))
      ? (args.kind as StyleKind)
      : undefined;
    const limit = typeof args.limit === "number" ? Math.round(args.limit) : undefined;
    const found = await ctx.runQuery(internal.style.styleLibrary.searchAs, {
      organizationId,
      userId,
      ...(query ? { query } : {}),
      ...(kind ? { kind } : {}),
      ...(limit ? { limit } : {}),
    });
    return {
      total: found.total,
      entries: found.entries.map((entry) => ({ ...entry, address: effectLink(entry.id) })),
    };
  },
  get_style: async ({ ctx, organizationId, userId, args }) => {
    const id = text(args.id);
    if (!id) throw new ToolSaid("id is needed, as search_styles gave it.");
    const entry = await ctx.runQuery(internal.style.styleLibrary.detailAs, {
      organizationId,
      userId,
      id,
    });
    if (!entry) throw new ToolSaid(`There is no ${id} in the team's library.`);
    return { ...entry, address: effectLink(entry.id) };
  },
  preview_style: async ({ ctx, organizationId, userId, args }) => {
    const id = text(args.id);
    if (!id) throw new ToolSaid("id is needed, as search_styles gave it.");
    await ctx.runMutation(internal.style.stylePreviews.makeAs, { organizationId, userId, id });
    return { id, status: "working", address: effectLink(id) };
  },
  check_style_preview: async ({ ctx, organizationId, args }) => {
    const id = text(args.id);
    if (!id) throw new ToolSaid("id is needed, as search_styles gave it.");
    const preview = await ctx.runQuery(internal.style.stylePreviews.latestAs, {
      organizationId,
      id,
    });
    if (!preview) return { id, status: "none", address: effectLink(id) };
    return {
      id,
      status: preview.status,
      on: preview.sourceName,
      ...(preview.error ? { error: preview.error } : {}),
      address: effectLink(id),
    };
  },
  draft_style: async ({ ctx, organizationId, userId, args }) => {
    const name = text(args.name);
    const summary = text(args.summary);
    const whenToUse = text(args.when_to_use);
    const html = text(args.html);
    if (!name || !summary || !whenToUse || !html) {
      throw new ToolSaid("name, summary, when_to_use and html are all needed.");
    }
    const place = (DRAFT_PLACES as string[]).includes(String(args.place))
      ? (args.place as (typeof DRAFT_PLACES)[number])
      : undefined;
    const saved = await ctx.runMutation(internal.style.styleLibrary.draftAs, {
      organizationId,
      userId,
      kind: "piece",
      name,
      summary,
      whenToUse,
      ...(text(args.when_not_to) ? { whenNotTo: text(args.when_not_to)! } : {}),
      ...(Array.isArray(args.tags)
        ? { tags: args.tags.filter((tag) => typeof tag === "string") }
        : {}),
      ...(place ? { place } : {}),
      ...(typeof args.seconds === "number" ? { seconds: args.seconds } : {}),
      block: { html, fields: Array.isArray(args.fields) ? args.fields : [] },
      ...(args.for === "me" || args.for === "team" ? { for: args.for } : {}),
    });
    return { ...saved, status: "draft", address: effectLink(saved.id) };
  },
  draft_edit_style: async ({ ctx, organizationId, userId, args }) => {
    const name = text(args.name);
    const summary = text(args.summary);
    const whenToUse = text(args.when_to_use);
    if (!name || !summary || !whenToUse) {
      throw new ToolSaid("name, summary and when_to_use are all needed.");
    }
    const pick = <T extends string>(value: unknown, from: readonly T[]) =>
      (from as readonly string[]).includes(String(value)) ? (value as T) : undefined;
    const flag = (value: unknown) => (typeof value === "boolean" ? value : undefined);
    const grade =
      args.grade && typeof args.grade === "object"
        ? Object.fromEntries(
            Object.entries(args.grade as Record<string, unknown>).filter(
              ([key, value]) =>
                ["brightness", "contrast", "saturation", "warmth"].includes(key) &&
                typeof value === "number",
            ),
          )
        : undefined;
    const chosen = {
      whenNotTo: text(args.when_not_to) ?? undefined,
      filmed: text(args.filmed) ?? undefined,
      tags: Array.isArray(args.tags)
        ? args.tags.filter((tag): tag is string => typeof tag === "string")
        : undefined,
      pace: pick(args.pace, EDIT_PACES),
      captions: text(args.captions) ?? undefined,
      graphics: text(args.graphics) ?? undefined,
      plan: flag(args.plan),
      behind: flag(args.behind),
      punchIns: flag(args.punch_ins),
      broll: pick(args.broll, EDIT_BROLL),
      brollLook: pick(args.broll_look, ["full", "window"] as const),
      grade,
      sounds: pick(args.sounds, EDIT_SOUNDS),
      music: flag(args.music),
      shapes: Array.isArray(args.shapes)
        ? args.shapes.filter((one): one is (typeof EDIT_SHAPES)[number] =>
            (EDIT_SHAPES as readonly unknown[]).includes(one),
          )
        : undefined,
      for: pick(args.for, ["team", "me"] as const),
    };
    const saved = await ctx.runMutation(internal.style.styleLibrary.draftEditStyleAs, {
      organizationId,
      userId,
      name,
      summary,
      whenToUse,
      ...Object.fromEntries(Object.entries(chosen).filter(([, value]) => value !== undefined)),
    });
    return { ...saved, status: "draft", address: effectLink(saved.id) };
  },
  ask_for_help: async ({ ctx, organizationId, userId, args }) => {
    const subject = text(args.subject);
    const message = text(args.message);
    if (!subject || !message) throw new ToolSaid("subject and message are both needed.");
    const opened = await ctx.runMutation(internal.team.support.openAs, {
      organizationId,
      userId,
      subject,
      body: message,
      ...(typeof args.category === "string" ? { category: args.category } : {}),
    });
    return { number: opened.number, address: `${site()}${opened.address}` };
  },
};
