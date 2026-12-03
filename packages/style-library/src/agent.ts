import { blockOf } from "./block";
import { KIND_LABELS } from "./library";
import { previewPlan } from "./preview";
import type { StyleEntry } from "./types";

/**
 * What the agent and AI apps connected over MCP are told about a library entry: enough to
 * pick one for a video, without the settings the toolkit reads.
 */

export interface EntryBrief {
  id: string;
  name: string;
  /** In words, such as "Motion graphic" or "Caption look". */
  kind: string;
  summary: string;
  when_to_use: string;
  /** Who made it: "Takewon", "Team", "Client" or "Just you". */
  owner: string;
  /** Waiting for someone to approve it. */
  draft: boolean;
  /** preview_style can draw it on one of the team's videos. */
  can_preview: boolean;
}

export interface EntryDetail extends EntryBrief {
  when_not_to: string;
  tags: string[];
  /** For a block effect: the words and settings it is filled with when it is placed. */
  fields?: { name: string; kind: string; needed: boolean }[];
  /** Why preview_style can't draw it, when it can't. */
  no_preview_reason?: string;
}

const OWNER_WORDS = {
  builtin: "takewon",
  team: "Team",
  client: "Client",
  profile: "Just you",
} as const;

/** The short form search returns, one per entry. */
export function entryBrief(entry: StyleEntry): EntryBrief {
  return {
    id: entry.id,
    name: entry.name,
    kind: KIND_LABELS[entry.kind],
    summary: entry.summary,
    when_to_use: entry.whenToUse,
    owner: OWNER_WORDS[entry.owner.level],
    draft: entry.status === "draft",
    can_preview: previewPlan(entry, "upload:check").ok,
  };
}

/** Everything get_style tells about one entry. */
export function entryDetail(entry: StyleEntry): EntryDetail {
  const plan = previewPlan(entry, "upload:check");
  const fields = blockOf(entry)?.fields?.map((field) => ({
    name: field.name,
    kind: field.kind ?? "text",
    needed: field.default === undefined && !field.optional,
  }));
  return {
    ...entryBrief(entry),
    when_not_to: entry.whenNotTo,
    tags: entry.tags,
    ...(fields?.length ? { fields } : {}),
    ...(plan.ok ? {} : { no_preview_reason: plan.reason }),
  };
}
