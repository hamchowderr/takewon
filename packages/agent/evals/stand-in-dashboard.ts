import { getFunctionName } from "convex/server";
import type { DashClient } from "../src/mastra/takewon/convex";
import type { TeamBrief } from "../src/mastra/takewon/team-brief";

/**
 * A stand-in for the dashboard's Convex backend, for evals and tests: it answers the few
 * functions the agent's tools call with made-up data, and writes down every call, so a
 * run can be checked for what the agent asked the dashboard to do. Nothing reaches a real
 * team.
 */

type DashCall = {
  kind: "query" | "mutation" | "action";
  name: string;
  args: Record<string, unknown>;
};

/**
 * The dashboard's own step catalogue and guides (automation-core), so the agent reads what
 * a real dashboard says. Loaded from the source at run time: the agent server never ships
 * them, and only evals and tests need them.
 */
type Draft = { name: string; trigger: unknown; nodes: unknown[]; edges: unknown[] };
type Catalogue = {
  applyOperations(draft: Draft, operations: unknown[]): Draft;
  outline(draft: Draft): string;
  draftProblems(draft: Draft): unknown[];
  getNodeType(type: string): unknown;
  nodeTypeIndex(): string;
  platformGuideText(names?: string[]): { text: string; unknown: string[] };
  motionGuideText(): string;
};
let catalogue: Promise<Catalogue> | undefined;
const CATALOGUE = new URL("../../automation-core/src/index.ts", import.meta.url).href;
const loadCatalogue = () => {
  catalogue ??= import(CATALOGUE) as Promise<Catalogue>;
  return catalogue;
};

/** The team's one automation: each new video is cut into clips for Reels, then approved. */
const CLIPS_FOR_SOCIAL = [
  { op: "trigger", trigger: { kind: "upload", fileType: "video" } },
  { op: "add", type: "clips", id: "clips", settings: { platform: "Instagram Reels" } },
  { op: "add", type: "approval", id: "approve", after: "clips" },
  { op: "tidy" },
];

export function standInDashboard() {
  const calls: DashCall[] = [];
  /** The automations as the agent has left them, made from the real step catalogue. */
  const drafts = new Map<string, Draft>();
  /** The automation last tried on an upload. */
  let tried: string | undefined;
  /** Functions the agent called that the stand-in has no answer for. */
  const misses: string[] = [];
  /** What Settings → Agent says for the team; null leaves the agent as the server sets it up. */
  let brief: TeamBrief | null = null;

  async function answer(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case "automations/automations:nodeTypes": {
        const { getNodeType, nodeTypeIndex } = await loadCatalogue();
        if (typeof args.type !== "string") return { index: nodeTypeIndex() };
        const found = getNodeType(args.type);
        if (!found) throw new Error(`There is no step type called ${args.type}.`);
        return { type: found };
      }
      case "automations/automations:platformGuide":
        return (await loadCatalogue()).platformGuideText(args.platforms as string[] | undefined);
      case "automations/automations:motionGuide":
        return { text: (await loadCatalogue()).motionGuideText() };
      case "automations/automations:list":
        return [
          {
            _id: "auto_open",
            name: "Clips for social",
            enabled: true,
            stepCount: 2,
            trigger: { kind: "upload" },
            lastRun: { status: "done" },
          },
        ];
      case "automations/automations:create": {
        const name = String(args.name ?? "New automation");
        drafts.set("auto_new", { name, trigger: { kind: "manual" }, nodes: [], edges: [] });
        return "auto_new";
      }
      case "automations/automations:describe":
        return describe(String(args.automationId));
      case "automations/automations:change": {
        const { applyOperations } = await loadCatalogue();
        const id = String(args.automationId);
        const next = applyOperations(await draftOf(id), args.operations as unknown[]);
        drafts.set(id, next);
        return describe(id);
      }
      case "library/storage:listUploads":
        return [
          {
            _id: "up_1",
            fileName: "talk.mp4",
            contentType: "video/mp4",
            status: "ready",
            purpose: null,
            details: { duration: 81 },
          },
        ];
      case "automations/automations:tryOnUpload":
        tried = String(args.automationId);
        return { runId: "run_1", fileName: "talk.mp4" };
      case "automations/runs:get": {
        // The try ran every step and stopped at the approval, as a real run would.
        const draft = await draftOf(tried ?? "auto_open");
        const nodes = draft.nodes as { id: string; kind: string }[];
        return {
          _id: String(args.runId),
          automationId: tried,
          status: nodes.some((node) => node.kind === "approval") ? "waiting" : "done",
          error: null,
          nodes,
          steps: nodes.map((node) => ({
            nodeId: node.id,
            status: node.kind === "approval" ? "waiting" : "done",
            error: null,
            outputs: node.kind === "approval" ? [] : [`${node.id}-1.mp4`, `${node.id}-2.mp4`],
            retries: 0,
          })),
        };
      }
      case "automations/workflows:describeFor":
        // In no workflow yet; one made from it would be the automation alone.
        return {
          workflow: null,
          proposal: {
            name: "Clips for social",
            kind: "own",
            review_on: true,
            reviewers: [],
            automations: [
              {
                automation_id: String(args.automationId),
                name: "Clips for social",
                reviewed_here: true,
                own_approval: true,
              },
            ],
          },
        };
      case "team/teamSettings:agentBrief":
        if (brief) return brief;
        throw new Error("No team settings in this run");
      default:
        throw new Error(`The stand-in dashboard has no answer for ${name}`);
    }
  }

  /** The team's Clips for social (auto_open), or one the agent made in this run. */
  async function draftOf(id: string): Promise<Draft> {
    const kept = drafts.get(id);
    if (kept) return kept;
    const { applyOperations } = await loadCatalogue();
    const draft = applyOperations(
      { name: "Clips for social", trigger: { kind: "manual" }, nodes: [], edges: [] },
      CLIPS_FOR_SOCIAL,
    );
    drafts.set(id, draft);
    return draft;
  }

  async function describe(id: string) {
    const { outline, draftProblems } = await loadCatalogue();
    const draft = await draftOf(id);
    return {
      outline: outline(draft),
      problems: draftProblems(draft),
      // The team's Clips for social is on, as the list says; a new one starts off.
      enabled: id !== "auto_new",
      draft: false,
      music: [],
    };
  }

  const record = (kind: DashCall["kind"]) => async (ref: never, args: Record<string, unknown>) => {
    const name = getFunctionName(ref);
    // The team's settings are read on every turn; the checks are about the work asked for.
    if (name !== "team/teamSettings:agentBrief") calls.push({ kind, name, args });
    try {
      return await answer(name, args);
    } catch (caught) {
      if (name !== "team/teamSettings:agentBrief") misses.push(name);
      throw caught;
    }
  };

  const client = {
    query: record("query"),
    mutation: record("mutation"),
    action: record("action"),
  } as unknown as DashClient;

  return {
    client,
    calls,
    misses,
    /** Forget the calls so far. */
    reset() {
      calls.length = 0;
      misses.length = 0;
      drafts.clear();
      tried = undefined;
    },
    /** Set what the team published in Settings → Agent. */
    setBrief(next: TeamBrief | null) {
      brief = next;
    },
  };
}
