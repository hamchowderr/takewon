import { KEEP_DISCLOSURE, BODY_ONLY } from "@takewon/step-catalog";
import { NODE_GAP } from "./graph";
import type { Starter } from "./starters";
import {
  cleanup,
  step,
  chain,
  AD_MIDDLE,
  adFinishes,
  footageCheck,
  AD_SHAPES,
  AD_CAPTIONS,
} from "./starters-parts";

/** The ready-made ad workflows: creator takes cut into variants, lengths and shapes. */
export const AD_WORKFLOWS: Starter[] = [
  {
    id: "ugc-ad-variants",
    category: "variants",
    name: "UGC Ad Variants",
    description:
      "Start it with the creator's base cut and pick their other hook and ending takes on the first step. You get every hook and ending pairing at 6, 15, 30 and 60 seconds, in 9:16, 4:5 and 16:9, both clean and captioned, each with your background music under it and without, named for what is in it, like h02_c01_15s_9x16 and h02_c01_15s_9x16_music, kept in a folder per creator and per shape, with an Ad files.csv list for your ads manager. Plain editing on real footage, no AI.",
    group: "workflow",
    trigger: { kind: "manual" },
    nodes: [
      step("variants_1", "recipe-hook-variants", 0, AD_MIDDLE),
      step("lengths_1", "recipe-length-cuts", 1, AD_MIDDLE, {
        lengths: "6, 15, 30, 60",
        ending_seconds: 4,
        disclosure: KEEP_DISCLOSURE,
      }),
      ...adFinishes("lengths_1", 2).nodes,
    ],
    edges: [...chain("variants_1", "lengths_1"), ...adFinishes("lengths_1", 2).edges],
  },
  {
    id: "ugc-clean-takes",
    category: "variants",
    name: "Clean Up Takes For UGC Ads",
    description:
      "For raw UGC recordings, dropped in a folder per creator inside raw-takes. The creator says \u201chook one\u201d, \u201chook two\u201d\u2026 before each opening and \u201cbody\u201d before the main part. Each recording is checked first (vertical, sharp enough, sound clear, no black or frozen picture) and the team is told about any problem before editing starts. It comes back with its long pauses taken down and its retakes gone, every hook take as a file of its own and the body as another, in hooks and body folders per creator, ready for UGC Ad Variants. Plain rules on the transcript and the pauses, no AI.",
    group: "workflow",
    trigger: { kind: "folder", prefix: "raw-takes/", fileType: "video" },
    nodes: [footageCheck(), { ...cleanup({ hooks: "said" }), position: { x: NODE_GAP, y: 0 } }],
    edges: chain("check_1", "cleanup_1"),
  },
  {
    id: "ugc-ad-variants-from-creator-folders",
    category: "variants",
    name: "UGC Ad Variants From Creator Folders",
    description:
      "Starts by itself: each creator drops their takes in ugc/<creator>/hooks/, ugc/<creator>/body/ and, if they have other calls to action, ugc/<creator>/endings/. A few minutes after the last one lands, every take is checked (vertical, sharp enough, sound clear, no black or frozen picture, long enough) and the team is told about any problem before editing starts. Then every hook goes in front of the body with each ending, then each pairing is cut to 6, 15, 30 and 60 seconds in 9:16, 4:5 and 16:9, clean and captioned, each with your background music under it and without, named like h02_c01_15s_9x16 and h02_c01_15s_9x16_music, in the creator's own folder with an Ad files.csv list. Nobody presses start or picks takes. Plain editing on real footage, no AI.",
    group: "workflow",
    trigger: { kind: "folder", prefix: "ugc/", fileType: "video", layout: "creators" },
    nodes: [
      { ...footageCheck(), position: { x: 0, y: AD_MIDDLE * 150 } },
      step("variants_1", "recipe-hook-variants", 1, AD_MIDDLE, { base_cut: BODY_ONLY }),
      step("lengths_1", "recipe-length-cuts", 2, AD_MIDDLE, {
        lengths: "6, 15, 30, 60",
        ending_seconds: 4,
        disclosure: KEEP_DISCLOSURE,
      }),
      ...adFinishes("lengths_1", 3).nodes,
    ],
    edges: [...chain("check_1", "variants_1", "lengths_1"), ...adFinishes("lengths_1", 3).edges],
  },
  {
    id: "ad-length-cuts",
    category: "variants",
    name: "Ad Length Cuts In Every Shape",
    description:
      "Each finished ad or promo you upload is cut to 6, 15, 30 and 60 seconds, keeping its call to action at the end, then made 9:16, 4:5 and 16:9. Every cut ends in a pause, never mid-word, and is named like 15s_9x16, in one folder per shape with an Ad files.csv list.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("lengths_1", "recipe-length-cuts", 0, 0, {
        lengths: "6, 15, 30, 60",
        ending_seconds: 4,
        disclosure: KEEP_DISCLOSURE,
      }),
      ...AD_SHAPES.map(([width, height], row) =>
        step(`shape_${row + 1}`, "recipe-blur-fill", 1, row, { width, height }),
      ),
    ],
    edges: AD_SHAPES.flatMap((_, row) => chain("lengths_1", `shape_${row + 1}`)),
  },
  {
    id: "teaser-lengths",
    category: "variants",
    name: "Teasers In Three Lengths",
    description:
      "For coaches, podcasters and brands: each video you upload becomes a 15, 30 and 60 second teaser from its start, each ending in a pause, then captioned. Post the length each platform likes best.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("lengths_1", "recipe-length-cuts", 0, 0, { lengths: "15, 30, 60" }),
      step("caption_1", "video-caption", 1),
    ],
    edges: chain("lengths_1", "caption_1"),
  },
  {
    id: "opening-line-tests",
    category: "variants",
    name: "Opening Line Tests",
    description:
      "Write up to five opening lines once. Each video you upload comes back as one copy per line, with that line big over the first three seconds, then captioned, so you can see which hook keeps people watching.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("lines_1", "recipe-opening-lines", 0),
      step("caption_1", "video-caption", 1, 0, AD_CAPTIONS),
    ],
    edges: chain("lines_1", "caption_1"),
  },
];
