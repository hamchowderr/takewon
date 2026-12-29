import type { AutomationEdge, AutomationNode } from "./graph";
import type { Schedule } from "./schedule";
import { WORKFLOWS } from "./starters-workflows";
import { FOLLOW_ONS, RECIPES } from "./starters-more";
import type { UploadFrom } from "./upload-rule";

type FileType = "any" | "video" | "audio" | "image";

export type StarterTrigger =
  | { kind: "manual" }
  | { kind: "webhook" }
  | { kind: "schedule"; schedule: Schedule }
  | {
      kind: "upload";
      fileType: FileType;
      /** Only files at least this long, in seconds, start the automation. */
      minSeconds?: number;
      /** Only files at most this long, in seconds, start the automation. */
      maxSeconds?: number;
      /** Only files that came from this place start it (upload-rule.ts). Left out: any place. */
      from?: UploadFrom;
      /** Only files whose name holds one of these words, in any case. Left out: any name. */
      nameHas?: string[];
      /**
       * True: it never runs by itself; each upload it fits shows it, ready to run with one
       * press. Left out: it runs on every upload it fits.
       */
      ask?: boolean;
    }
  | {
      kind: "folder";
      prefix: string;
      fileType: FileType;
      /**
       * "creators": the folder holds one folder per creator with hooks/, body/ and endings/
       * in it, and each creator's takes start one run together (creator-folders.ts).
       * Left out: each new file starts a run of its own.
       */
      layout?: "creators";
    }
  | {
      /** Starts when a run of another of the team's automations ends; see chain.ts. */
      kind: "finished";
      /** The automation it follows. Empty until one is picked. */
      automationId: string;
      /** "done": after it works. "failed": after it fails. "either": both. */
      when: "done" | "failed" | "either";
    }
  | {
      /** Starts when a project slot moves to a status, on the slot's newest file. */
      kind: "slot";
      status: "todo" | "in_progress" | "review" | "approved" | "published";
      /** Which slots: one kind, or "any". */
      slotKind: "any" | "video" | "short" | "thumbnail" | "audio" | "other";
    };

/** What a ready-made automation is for, so the whole list can be sorted and filtered. */
export type StarterCategory =
  "clips" | "variants" | "captions" | "audio" | "music" | "delivery" | "pictures" | "after";

export const STARTER_CATEGORIES: { id: StarterCategory; label: string }[] = [
  { id: "clips", label: "Clips and shapes" },
  { id: "variants", label: "Hooks, lengths and ad variants" },
  { id: "captions", label: "Captions and text" },
  { id: "audio", label: "Audio and podcasts" },
  { id: "music", label: "Music" },
  { id: "delivery", label: "Delivery" },
  { id: "pictures", label: "Pictures and logos" },
  { id: "after", label: "After another automation" },
];

export interface Starter {
  id: string;
  name: string;
  description: string;
  /** "workflow" is several steps chained; "recipe" is a single ready-made FFmpeg step. */
  group: "workflow" | "recipe";
  category: StarterCategory;
  trigger: StarterTrigger;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  /**
   * For one that starts when another automation finishes: the ready-made automations it
   * is made to follow, best fit first. Setting it up after one of them wires the two.
   */
  follows?: string[];
  /** Other words people search for it by, such as "zoom" or "lesson", when its name and description do not say them. */
  keywords?: string[];
}

/** Ready-made automations a team can start from and then change. */
export const STARTERS: Starter[] = [...WORKFLOWS, ...FOLLOW_ONS, ...RECIPES];
