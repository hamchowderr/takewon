import {
  SPOTIFY_CANVAS_STEP,
  SEPARATE_MIC_STEP,
  beatRecipes,
  editingRecipes,
  micRecipes,
  moreRecipes,
  recipes,
  spotifyCanvasStep,
  variantRecipes,
} from "@takewon/step-catalog";
import { clipsGraph } from "./setup";
import type { Starter, StarterCategory } from "./starters";
import { after, bestMoments, step, chain, approval, IMAGE_FIRST } from "./starters-parts";

/**
 * Ready-made automations that carry on from another one: each starts by itself when a run
 * of the one it follows ends, and works on that run's finished files.
 */
export const FOLLOW_ONS: Starter[] = [
  {
    id: "brand-every-clip",
    category: "after",
    name: "Brand Every Clip",
    description:
      "Starts when your clips are made. Each clip gets your logo in the top right corner and finishes on your end card from Settings.",
    group: "workflow",
    trigger: after(),
    follows: [
      "social-clips",
      "clips-follow-speaker",
      "clips-with-broll",
      "coaching-session-pack",
      "clips-from-episode",
      "backup-clips-follow-speaker",
    ],
    nodes: [step("logo_1", "recipe-logo", 0), step("card_1", "recipe-video-card", 1)],
    edges: chain("logo_1", "card_1"),
  },
  {
    id: "ready-to-post",
    category: "after",
    name: "Ready To Post",
    description:
      "Starts when a captioned or branded video is finished. It is made web-ready with its sound at the loudness YouTube, TikTok and Spotify expect, and you get a thumbnail beside it.",
    group: "workflow",
    trigger: after(),
    follows: [
      "brand-every-clip",
      "caption-uploads",
      "caption-cleaned-recording",
      "clip-with-end-card",
      "talking-head-broll",
      "vertical-blur-captions",
      "folder-vertical-captions",
    ],
    nodes: [
      step("web_1", "recipe-web-ready", 0, 0),
      step("loudness_1", "recipe-loudness", 1, 0),
      step("thumbnail_1", "video-thumbnail", 0, 1),
    ],
    edges: chain("web_1", "loudness_1"),
  },
  {
    id: "every-shape-after-captions",
    category: "after",
    name: "Every Shape After Captions",
    description:
      "Starts when a captioned video is finished. It comes back as a vertical 9:16, a square 1:1 and a 4:5 for feeds, each over a blurred copy of itself so nothing is cut off.",
    group: "workflow",
    trigger: after(),
    follows: ["caption-uploads", "talking-head-broll", "clip-with-end-card"],
    nodes: [
      step("vertical_1", "recipe-blur-fill", 0, 0, { width: 1080, height: 1920 }),
      step("square_1", "recipe-blur-fill", 0, 1, { width: 1080, height: 1080 }),
      step("feed_1", "recipe-blur-fill", 0, 2, { width: 1080, height: 1350 }),
    ],
    edges: [],
  },
  {
    id: "backup-follow-speaker",
    category: "after",
    name: "Backup When Following The Speaker Fails",
    description:
      "Starts only when following the speaker fails. The same upload is fitted into a vertical frame over a blurred copy of itself, captioned and held for your approval, so you still get a video.",
    group: "workflow",
    trigger: after("failed"),
    follows: ["follow-speaker-vertical"],
    nodes: [
      step("fill_1", "recipe-blur-fill", 0),
      step("caption_1", "video-caption", 1),
      approval(2),
    ],
    edges: chain("fill_1", "caption_1", "approval"),
  },
  {
    id: "backup-clips-follow-speaker",
    category: "after",
    name: "Backup When Clips Can't Follow The Speaker",
    description:
      "Starts only when clips that follow the speaker fail. The same upload is cut into clips with a plain vertical crop, captioned and held for your approval, so you still get clips.",
    group: "workflow",
    trigger: after("failed"),
    follows: ["clips-follow-speaker"],
    ...clipsGraph({ platform: "Instagram Reels", captions: true, approve: true }),
  },
  {
    id: "clips-from-episode",
    category: "after",
    name: "Clips From The Episode",
    keywords: ["podcast"],
    description:
      "Starts when an episode, a recording pack or a cleaned-up recording is finished. The 5 best moments of the cleaned-up video become captioned clips that fit the platform you pick.",
    group: "workflow",
    trigger: after(),
    follows: ["podcast-package", "recording-pack", "clean-up-recording"],
    nodes: [bestMoments(), step("caption_1", "video-caption", 1)],
    edges: chain("moments_1", "caption_1"),
  },
  {
    id: "caption-cleaned-recording",
    category: "after",
    name: "Caption The Cleaned-Up Recording",
    description:
      "Starts when a recording has had its pauses and retakes taken out. The cleaned video is captioned and you get a thumbnail beside it.",
    group: "workflow",
    trigger: after(),
    follows: ["clean-up-recording"],
    nodes: [step("caption_1", "video-caption", 0, 0), step("thumbnail_1", "video-thumbnail", 0, 1)],
    edges: [],
  },
  {
    id: "episode-video-youtube",
    category: "after",
    name: "Episode Video For YouTube",
    description:
      "Starts when an episode's MP3 is made. It becomes a video of your logo as cover art with a moving sound wave in your brand colour, ready for YouTube.",
    group: "workflow",
    trigger: after(),
    follows: ["episode-audio-and-transcript"],
    nodes: [step("cover_1", "recipe-cover-art-video", 0)],
    edges: [],
  },
  {
    id: "lyric-video-vertical",
    category: "after",
    name: "Lyric Video For Reels And Shorts",
    description:
      "Starts once you approve a lyric video. You get a vertical version over a blurred background for Reels and Shorts, and a thumbnail.",
    group: "workflow",
    trigger: after(),
    follows: ["lyric-video"],
    nodes: [
      step("vertical_1", "recipe-blur-fill", 0, 0),
      step("thumbnail_1", "video-thumbnail", 0, 1),
    ],
    edges: [],
  },
  {
    id: "thumbnail-choices-after",
    category: "after",
    name: "Thumbnail Choices For Finished Videos",
    description:
      "Starts when a finished video is made. You get frames from across it, each with the video's name in a band in your brand colour and font, to pick a thumbnail from.",
    group: "workflow",
    trigger: after(),
    follows: ["talking-head-broll", "clip-with-end-card"],
    nodes: [
      step("frames_1", "recipe-frame-choices", 0),
      step("title_1", "recipe-title-on-picture", 1),
    ],
    edges: chain("frames_1", "title_1"),
  },
  {
    id: "branded-thumbnails-after",
    category: "after",
    name: "Branded Thumbnails For Finished Videos",
    description:
      "Starts when a finished video is made. You get three YouTube thumbnails from its best frames, with the person cut out, the video's name in your brand font and colour, and your logo, to pick one from.",
    group: "workflow",
    trigger: after(),
    follows: ["talking-head-broll", "clip-with-end-card"],
    nodes: [step("thumbnails_1", "image-thumbnail", 0)],
    edges: [],
  },
];

const RECIPE_CATEGORY: Record<string, StarterCategory> = {
  "recipe-join-videos": "clips",
  "recipe-clip": "clips",
  "recipe-crop-vertical": "clips",
  "recipe-reaction": "clips",
  "recipe-blur-fill": "clips",
  "recipe-frame": "pictures",
  "recipe-logo": "pictures",
  "recipe-picture-on-picture": "pictures",
  "recipe-picture-on-video": "pictures",
  "recipe-certificate": "pictures",
  "recipe-gif-preview": "pictures",
  "recipe-background-music": "audio",
  "recipe-voice-master": "audio",
  "recipe-cover-art-video": "music",
  "recipe-loudness": "delivery",
  "recipe-web-ready": "delivery",
  "recipe-picture-in-picture": "clips",
  "recipe-stack": "clips",
  "recipe-side-by-side": "clips",
  "recipe-green-screen": "clips",
  "recipe-fit-to-voiceover": "clips",
  "recipe-slideshow": "clips",
  "recipe-quote-card": "pictures",
  "recipe-title-on-picture": "pictures",
  "recipe-frame-choices": "pictures",
  "recipe-intro-outro": "delivery",
  "recipe-change-format": "delivery",
  "recipe-hook-variants": "variants",
  "recipe-length-cuts": "variants",
  "recipe-opening-lines": "variants",
  "recipe-variant-music": "variants",
  "recipe-song-teasers": "music",
  [SPOTIFY_CANVAS_STEP]: "music",
  "recipe-beat-cut": "music",
  "recipe-split-shots": "clips",
  "recipe-progress-bar": "clips",
  [SEPARATE_MIC_STEP]: "audio",
};

/** One automation per ready-made FFmpeg step: the toolkit's examples and the dashboard's own. */
export const RECIPES: Starter[] = [
  ...recipes,
  ...moreRecipes,
  ...editingRecipes,
  ...variantRecipes,
  ...beatRecipes,
  ...micRecipes,
  spotifyCanvasStep,
].map((recipe) => {
  // Cut To The Beat runs on an upload: the video is split at its own camera cuts first,
  // and those shots are what it cuts to the music.
  if (recipe.id === "recipe-beat-cut") {
    return {
      id: recipe.id,
      name: recipe.title,
      description:
        "Upload a video and it comes back cut to your music: split into its shots where the camera cuts, then the shots cut together so the picture changes on the beat. Uses your team's first music track from Settings unless you pick another on the Cut To The Beat step.",
      group: "recipe" as const,
      category: RECIPE_CATEGORY[recipe.id],
      trigger: { kind: "upload" as const, fileType: "video" as const },
      nodes: [
        step("split_shots_1", "recipe-split-shots", 0),
        step("beat_cut_1", recipe.id, 1, 0, {
          order: "mixed up",
          cut_every: "with the music's energy",
        }),
      ],
      edges: chain("split_shots_1", "beat_cut_1"),
    };
  }
  // With no file to start from, or a list of them, the team starts it by hand.
  // Hook And Ending Variants needs its other takes picked, and a separate mic its mic
  // recording, so they are started by hand too.
  const many =
    Boolean(recipe.listInput) ||
    recipe.primaryInput === null ||
    recipe.id === "recipe-hook-variants" ||
    recipe.id === SEPARATE_MIC_STEP;
  return {
    id: recipe.id,
    name: recipe.id === SPOTIFY_CANVAS_STEP ? "Spotify Canvas From A Music Video" : recipe.title,
    description: recipe.description,
    group: "recipe" as const,
    // Every other recipe writes text on a picture or video.
    category: RECIPE_CATEGORY[recipe.id] ?? "captions",
    trigger: many
      ? { kind: "manual" as const }
      : {
          kind: "upload" as const,
          // A Canvas from cover art has its own ready-made, Spotify Canvas From Cover Art.
          fileType: IMAGE_FIRST.has(recipe.primaryInput ?? "")
            ? ("image" as const)
            : recipe.id === SPOTIFY_CANVAS_STEP
              ? ("video" as const)
              : recipe.id === "recipe-voice-master" || recipe.primaryInput === "media_url"
                ? ("any" as const)
                : recipe.primaryInput === "audio_url"
                  ? ("audio" as const)
                  : ("video" as const),
        },
    nodes: [step(`${recipe.id.replace(/^recipe-/, "").replace(/-/g, "_")}_1`, recipe.id, 0)],
    edges: [],
  };
});
