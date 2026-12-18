import {
  applyEditStyles,
  type AutomationEdge,
  type AutomationNode,
  EDIT_STYLE_KIND,
  type EditStrength,
  type EditStyleRecipe,
  editStyleSettings,
} from "@takewon/automation-core";
import { builtinEntry, editStyleRecipe, parseId, type StyleEntry } from "@takewon/style-library";
import { v } from "convex/values";

import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { savedEntry } from "../style/styleLibrary";
import { brandOf } from "./queue";

/** A style picked with its strength, as the team's default or for an upload. */
export const editStyleChoiceValidator = v.object({
  id: v.string(),
  strength: v.union(v.literal("light"), v.literal("normal"), v.literal("strong")),
});

/** The style a run used, kept on the run so it shows which one and which version. */
export interface UsedEditStyle {
  nodeId: string;
  id: string;
  name: string;
  version: number;
  strength: EditStrength;
}

/** One entry by id: Takewon's own, or one the team saved (never another team's). */
export async function editStyleEntryOf(
  ctx: QueryCtx,
  organizationId: string,
  id: string,
): Promise<StyleEntry | null> {
  const parsed = parseId(id);
  if (!parsed) return null;
  if (parsed.source === "builtin") return builtinEntry(id);
  const docId = ctx.db.normalizeId("styleEntries", parsed.id);
  const doc = docId ? await ctx.db.get(docId) : null;
  if (!doc || doc.organizationId !== organizationId || doc.status !== "approved") return null;
  return savedEntry(doc);
}

/** The team's default edit style, as set on the Effects page; null when it has none. */
export async function teamEditStyleOf(
  ctx: QueryCtx,
  organizationId: string,
): Promise<{ id: string; strength: EditStrength } | null> {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return settings?.editStyle ?? null;
}

/**
 * The run's steps with each Edit In A Style step's style laid on, and the styles used.
 * A style that cannot be found (deleted, or not the team's) leaves the steps as they are.
 */
export async function withEditStyles(
  ctx: QueryCtx,
  organizationId: string,
  clientId: Id<"clients"> | undefined,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
  uploadStyle: { id: string; strength: EditStrength } | null = null,
): Promise<{ nodes: AutomationNode[]; used: UsedEditStyle[] }> {
  const styleNodes = nodes.filter((node) => node.kind === EDIT_STYLE_KIND && !node.off);
  if (styleNodes.length === 0) return { nodes, used: [] };
  // A step that picks no style uses the style picked for the upload, then the team's default.
  const teamDefault = uploadStyle ?? (await teamEditStyleOf(ctx, organizationId));

  const recipes: Record<string, { recipe: EditStyleRecipe; strength: EditStrength }> = {};
  const used: UsedEditStyle[] = [];
  for (const node of styleNodes) {
    const own = editStyleSettings(node.input ?? {});
    // A step that picks no style uses that one, at its strength unless the step sets its own.
    const style = own.style || teamDefault?.id || "";
    const strength =
      own.style || node.input?.strength !== undefined
        ? own.strength
        : (teamDefault?.strength ?? "normal");
    const entry = style ? await editStyleEntryOf(ctx, organizationId, style) : null;
    if (!entry || entry.kind !== "edit_style") continue;
    // References inside a saved style (a saved look, a saved caption style) are looked up first.
    const refs = new Map<string, StyleEntry | null>();
    for (const item of (entry.body.items as { ref?: unknown }[] | undefined) ?? []) {
      if (typeof item?.ref === "string" && !refs.has(item.ref)) {
        refs.set(item.ref, await editStyleEntryOf(ctx, organizationId, item.ref));
      }
    }
    recipes[node.id] = {
      recipe: editStyleRecipe(entry, (id) => refs.get(id) ?? null),
      strength,
    };
    used.push({
      nodeId: node.id,
      id: entry.id,
      name: entry.name,
      version: entry.version,
      strength,
    });
  }
  if (used.length === 0) return { nodes, used };
  const brand = await brandOf(ctx, organizationId, clientId);
  return {
    nodes: applyEditStyles(nodes, edges, recipes, { hasMusic: Boolean(brand.music) }),
    used,
  };
}
