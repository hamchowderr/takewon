import { HOOK_TITLE_STEP, SPOTIFY_CANVAS_STEP } from "@takewon/step-catalog";
import { FOLLOW_SPEAKER_STEP } from "./follow";
import { NODE_GAP } from "./graph";
import { recapPostSteps } from "./recap-post";
import { clipsGraph } from "./setup";
import type { Starter } from "./starters";
import { AD_WORKFLOWS } from "./starters-ads";
import { bestMoments, cleanup, step, chain, approval } from "./starters-parts";

export const WORKFLOWS: Starter[] = [
  {
    id: "edit-in-a-style",
    category: "clips",
    name: "Edit In A Style",
    description:
      "Pick an edit style from the Effects page, such as Boardroom or Rapid Fire, and each video you upload is edited in it: the pauses cut, then the captions, motion graphics, cutaways, colour and sound the style uses. Parts a style leaves out are skipped, and any setting you change on a step yourself wins.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      {
        id: "style_1",
        kind: "edit-style",
        input: { style: "builtin:edit_style/keynote" },
        position: { x: 0, y: 0 },
      },
      { ...cleanup(), position: { x: NODE_GAP, y: 0 } },
      { id: "broll_1", kind: "broll", input: {}, position: { x: 2 * NODE_GAP, y: 0 } },
      { id: "motion_plan_1", kind: "motion-plan", input: {}, position: { x: 3 * NODE_GAP, y: 0 } },
      { id: "motion_1", kind: "motion", input: {}, position: { x: 4 * NODE_GAP, y: 0 } },
      step("caption_1", "video-caption", 5),
      step("grade_1", "recipe-colour-grade", 6),
      step("music_1", "recipe-background-music", 7),
      step("loudness_1", "recipe-loudness", 8),
    ],
    edges: chain(
      "style_1",
      "cleanup_1",
      "broll_1",
      "motion_plan_1",
      "motion_1",
      "caption_1",
      "grade_1",
      "music_1",
      "loudness_1",
    ),
  },
  {
    id: "clean-up-recording",
    category: "clips",
    name: "Clean Up Pauses And Retakes",
    description:
      "Each recording you upload comes back ready to edit: long pauses taken down to a short breath and every line you said again kept only as its last take, with picture and voice still together.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [cleanup({ hooks: "none" })],
    edges: [],
  },
  {
    id: "social-clips",
    category: "clips",
    name: "Clips For Social",
    description:
      "Every long video that arrives is cut at pauses in speech into clips that fit the platform you pick, reframed for it, and captioned.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    ...clipsGraph({ platform: "Instagram Reels", captions: true, approve: false }),
  },
  {
    id: "clips-follow-speaker",
    category: "clips",
    name: "Clips That Follow The Speaker",
    keywords: ["podcast", "interview", "episode"],
    description:
      "Every long video that arrives is cut at pauses in speech into vertical clips. In each clip the frame follows whoever is talking and cuts across when someone else speaks, then captions go on.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      {
        id: "clips",
        kind: "clips",
        input: { platform: "Instagram Reels" },
        position: { x: 0, y: 0 },
      },
      step("follow_1", FOLLOW_SPEAKER_STEP, 1),
      step("caption_1", "video-caption", 2),
    ],
    edges: chain("clips", "follow_1", "caption_1"),
  },
  {
    id: "best-clips-follow-speaker",
    category: "clips",
    name: "Best Clips That Follow The Speaker",
    keywords: ["podcast", "interview", "episode", "best moments"],
    description:
      "Every long video that arrives gives you its 5 best moments as vertical clips. In each clip the frame follows whoever is talking and cuts across when someone else speaks, then captions go on. On the Best Moments step you set how many clips, how long, and what makes a good moment. The team's agent picks the moments, once per video.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      bestMoments(),
      step("follow_1", FOLLOW_SPEAKER_STEP, 1),
      step("caption_1", "video-caption", 2),
    ],
    edges: chain("moments_1", "follow_1", "caption_1"),
  },
  {
    id: "follow-speaker-vertical",
    category: "clips",
    name: "Vertical That Follows The Speaker",
    description:
      "Each wide video you upload comes back vertical, with the frame on whoever is talking: it holds on them, drifts as they move and cuts across when someone else speaks.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [step("follow_1", FOLLOW_SPEAKER_STEP, 0, 0, { aspect: "9:16" })],
    edges: [],
  },
  {
    id: "folder-vertical-captions",
    category: "clips",
    name: "Vertical And Captioned From A Watched Folder",
    description:
      "Drop a video in a folder of your bucket. It is cropped to vertical, captioned, and waits for your approval.",
    group: "workflow",
    trigger: { kind: "folder", prefix: "Source Videos/", fileType: "video" },
    nodes: [
      step("vertical_1", "recipe-crop-vertical", 0),
      step("caption_1", "video-caption", 1),
      approval(2),
    ],
    edges: chain("vertical_1", "caption_1", "approval"),
  },
  {
    id: "caption-uploads",
    category: "captions",
    name: "Caption Every New Upload",
    description: "Each video you upload comes back with captions burned in.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [step("caption_1", "video-caption", 0)],
    edges: [],
  },
  {
    id: "episode-audio-and-transcript",
    category: "audio",
    name: "Episode To Audio And Transcript",
    description:
      "Upload a recording and get an MP3 and a transcript side by side, ready for show notes.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "any" },
    nodes: [step("mp3_1", "media-to-mp3", 0, 0), step("transcribe_1", "media-transcribe", 0, 1)],
    edges: [],
  },
  {
    id: "branded-clip",
    category: "pictures",
    name: "Captioned Video With Your Logo",
    description:
      "Captions each upload, puts your logo in the corner, and saves a frame to use as the thumbnail.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("caption_1", "video-caption", 0),
      step("logo_1", "recipe-logo", 1),
      step("frame_1", "recipe-frame", 2),
    ],
    edges: chain("caption_1", "logo_1", "frame_1"),
  },
  {
    id: "link-to-transcript",
    category: "audio",
    name: "Transcribe A Link",
    description:
      "Another tool calls this automation's address with a link. The media is downloaded and transcribed.",
    group: "workflow",
    trigger: { kind: "webhook" },
    nodes: [step("download_1", "media-download", 0), step("transcribe_1", "media-transcribe", 1)],
    edges: chain("download_1", "transcribe_1"),
  },
  {
    id: "vertical-blur-captions",
    category: "clips",
    name: "Vertical With A Blurred Background, Captioned",
    description:
      "Every wide video you upload is fitted into a vertical frame over a blurred copy of itself, so nothing is cut off, then captioned and held for your approval.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("fill_1", "recipe-blur-fill", 0),
      step("caption_1", "video-caption", 1),
      approval(2),
    ],
    edges: chain("fill_1", "caption_1", "approval"),
  },
  {
    id: "every-shape",
    category: "clips",
    name: "Every Shape From One Upload",
    description:
      "One upload comes back as a vertical 9:16, a square 1:1 and a 4:5 for feeds, each with a blurred background instead of cropping.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("vertical_1", "recipe-blur-fill", 0, 0, { width: 1080, height: 1920 }),
      step("square_1", "recipe-blur-fill", 0, 1, { width: 1080, height: 1080 }),
      step("feed_1", "recipe-blur-fill", 0, 2, { width: 1080, height: 1350 }),
    ],
    edges: [],
  },
  {
    id: "web-set",
    category: "delivery",
    name: "Web Set For Every Upload",
    description:
      "Each video you upload gets a web-ready MP4, a vertical version, a thumbnail and a GIF preview, all made at once.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("web_1", "recipe-web-ready", 0, 0),
      step("vertical_1", "recipe-blur-fill", 0, 1),
      step("thumbnail_1", "video-thumbnail", 0, 2),
      step("gif_1", "recipe-gif-preview", 0, 3),
    ],
    edges: [],
  },
  {
    id: "delivery-pass",
    category: "delivery",
    name: "Delivery Pass For Finished Videos",
    description:
      "Drop a finished video in a folder. It comes back web-ready with its sound at the loudness YouTube, TikTok and Spotify expect.",
    group: "workflow",
    trigger: { kind: "folder", prefix: "finished/", fileType: "video" },
    nodes: [step("web_1", "recipe-web-ready", 0), step("loudness_1", "recipe-loudness", 1)],
    edges: chain("web_1", "loudness_1"),
  },
  {
    id: "audio-to-video",
    category: "music",
    name: "Audio To Video With Cover Art",
    description:
      "Upload a song or an episode and get a video of it: your cover art with a moving sound wave, ready for YouTube.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "audio" },
    nodes: [step("cover_1", "recipe-cover-art-video", 0)],
    edges: [],
  },
  {
    id: "lyric-video",
    category: "music",
    name: "Lyric Video With Highlighted Words",
    description:
      "Upload a song. You check its words and fix any it heard wrong, then it becomes a video of the cover art with the words lighting up as they are sung.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "audio" },
    // The words are checked before the captions are drawn, as lyric and caption tools do,
    // so a fixed word is drawn at the time it was sung.
    nodes: [
      step("cover_1", "recipe-cover-art-video", 0, 0, { waveform: false }),
      approval(1, { fixWords: true }),
      step("caption_1", "video-caption", 2, 0, {
        settings: { style: "karaoke", position: "middle_center" },
      }),
    ],
    edges: chain("cover_1", "approval", "caption_1"),
  },
  {
    id: "music-release-pack",
    category: "music",
    name: "Music Release Pack",
    description:
      "From one song and its cover art: a 16:9 video with a sound wave, a vertical version for Shorts and Reels, and a thumbnail.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "audio" },
    // Both shapes are drawn from the song and its art: a vertical made from the 16:9 video
    // would show that video small inside a blur.
    nodes: [
      step("cover_1", "recipe-cover-art-video", 0, 0, { fill: "blur" }),
      step("vertical_1", "recipe-cover-art-video", 0, 1, {
        width: 1080,
        height: 1920,
        fill: "blur",
      }),
      step("thumbnail_1", "video-thumbnail", 1, 0),
    ],
    edges: chain("cover_1", "thumbnail_1"),
  },
  {
    id: "podcast-master",
    category: "audio",
    name: "Podcast Master And Transcript",
    description:
      "Upload a raw episode, audio or video. The voice is cleaned up and brought to podcast loudness as an MP3, and the MP3 is transcribed for show notes.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "any" },
    nodes: [
      step("master_1", "recipe-voice-master", 0),
      step("transcribe_1", "media-transcribe", 1),
    ],
    edges: chain("master_1", "transcribe_1"),
  },
  {
    id: "recording-pack",
    category: "audio",
    name: "Sermon, Webinar Or Lecture Pack",
    description:
      "Upload the full recording. Its sound is evened out, then you get an MP3 for the podcast feed, a transcript and a thumbnail.",
    keywords: ["talk", "keynote", "panel", "zoom", "meeting", "church"],
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("loudness_1", "recipe-loudness", 0),
      step("mp3_1", "media-to-mp3", 1, 0),
      step("transcribe_1", "media-transcribe", 1, 1),
      step("thumbnail_1", "video-thumbnail", 1, 2),
    ],
    edges: [
      ...chain("loudness_1", "mp3_1"),
      ...chain("loudness_1", "transcribe_1"),
      ...chain("loudness_1", "thumbnail_1"),
    ],
  },
  {
    id: "coaching-session-pack",
    category: "clips",
    name: "Coaching Session Pack",
    keywords: ["lesson", "course", "class", "zoom", "meeting", "call"],
    description:
      "Upload a full coaching session, call or webinar. It is split into chapters with show notes, you get a transcript, and the best moments are cut as captioned clips for the platform you pick. The AI reads the transcript once to pick; the cutting is plain editing.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      { id: "chapters_1", kind: "chapters", input: {}, position: { x: 0, y: 0 } },
      {
        id: "moments_1",
        kind: "moments",
        input: { platform: "Instagram Reels" },
        position: { x: NODE_GAP, y: 0 },
      },
      step("caption_1", "video-caption", 2),
      step("transcribe_1", "media-transcribe", 1, 1),
    ],
    edges: [
      ...chain("chapters_1", "moments_1", "caption_1"),
      ...chain("chapters_1", "transcribe_1"),
    ],
  },
  {
    id: "lesson-chapters",
    category: "captions",
    name: "Lesson Chapters",
    description:
      "Upload a lesson or class recording. It is split into chapters with a title and a start time for each, ready for the course page or the video description. Nothing is cut.",
    keywords: ["course", "class", "module", "lecture", "timestamps"],
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [{ id: "chapters_1", kind: "chapters", input: {}, position: { x: 0, y: 0 } }],
    edges: [],
  },
  {
    id: "recap-post",
    category: "captions",
    name: "LinkedIn Recap Post",
    description:
      "Upload a webinar, talk or episode. It is split into chapters, then your agent writes a LinkedIn post that recaps it for people who missed it, from what was said. The post shows on the run's page to copy. Nothing is posted for you.",
    keywords: ["recap", "summary", "write-up", "post", "webinar", "panel", "talk"],
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    ...recapPostSteps(),
  },
  {
    id: "webinar-highlights",
    category: "clips",
    name: "Webinar Highlights",
    description:
      "Upload a webinar or panel recording. It is split into chapters, the 5 best moments are cut as captioned clips for LinkedIn, and you get a transcript and a thumbnail for the replay. The AI reads the transcript once to pick the moments; the cutting is plain editing.",
    keywords: ["panel", "zoom", "meeting", "live", "event", "talk"],
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      { id: "chapters_1", kind: "chapters", input: {}, position: { x: 0, y: 0 } },
      {
        id: "moments_1",
        kind: "moments",
        input: { platform: "LinkedIn", count: 5, minSeconds: 20, maxSeconds: 90 },
        position: { x: NODE_GAP, y: 0 },
      },
      step("caption_1", "video-caption", 2),
      step("transcribe_1", "media-transcribe", 1, 1),
      step("thumbnail_1", "video-thumbnail", 1, 2),
    ],
    edges: [
      ...chain("chapters_1", "moments_1", "caption_1"),
      ...chain("chapters_1", "transcribe_1"),
      ...chain("chapters_1", "thumbnail_1"),
    ],
  },
  {
    id: "old-talk-to-posts",
    category: "clips",
    name: "Old Talk To Posts",
    keywords: ["panel", "lecture", "sermon"],
    description:
      "Upload an old talk, webinar or keynote of 10 minutes or more. The best moments, each one whole point of 20 to 90 seconds ending on the speaker's closing line, are cut as vertical clips that follow the speaker, or show the whole slide when the talk is on a slide, with the clip's title as a hook where the captions sit for its first 3 seconds and captions after it, and the sound brought to the loudness Reels and TikTok play at. Moments on slides too crowded to read on a phone are skipped. A carousel is written from the same talk in your brand. You also get chapters and a transcript. The AI reads the transcript to pick the moments and write the slides; the cutting is plain editing.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video", minSeconds: 600 },
    nodes: [
      { id: "chapters_1", kind: "chapters", input: {}, position: { x: 0, y: 0 } },
      {
        id: "moments_1",
        kind: "moments",
        input: {
          platform: "Instagram Reels",
          count: 5,
          minSeconds: 20,
          maxSeconds: 90,
          lookFor:
            "One whole point the speaker makes: the setup and the payoff, so it makes sense to someone who never saw the talk. End on the speaker's closing line for that point, never in the middle of a story. Prefer a clear claim, a number, a story or a rule of thumb.",
          skipCrowded: true,
        },
        position: { x: NODE_GAP, y: 0 },
      },
      step("follow_1", FOLLOW_SPEAKER_STEP, 2, 0, { screens: "fit" }),
      // Captions wait while the hook title sits in their place, so one text shows at a time
      // and nothing covers the speaker's face.
      step("caption_1", "video-caption", 3, 0, {
        exclude_time_ranges: [{ start: "00:00:00.000", end: "00:00:03.000" }],
      }),
      step("hook_1", HOOK_TITLE_STEP, 4, 0, { place: "captions" }),
      step("loudness_1", "recipe-loudness", 5),
      step("transcribe_1", "media-transcribe", 1, 1),
      { id: "carousel_1", kind: "carousel", input: {}, position: { x: 0, y: 300 } },
    ],
    edges: [
      ...chain("chapters_1", "moments_1", "follow_1", "caption_1", "hook_1", "loudness_1"),
      ...chain("chapters_1", "transcribe_1"),
    ],
  },
  {
    id: "carousel-from-video",
    category: "pictures",
    name: "Carousel From A Video",
    description:
      "Upload a video or a podcast episode. The AI writes a carousel from what you said, a hook, your points and a call to action, and it is drawn in your brand colour, font and logo: a PNG for each slide for Instagram and one PDF for a LinkedIn document post. Every slide is checked against your words.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "any" },
    nodes: [{ id: "carousel_1", kind: "carousel", input: {}, position: { x: 0, y: 0 } }],
    edges: [],
  },
  {
    id: "talking-head-broll",
    category: "clips",
    name: "Talking Head With B-Roll",
    description:
      "Each video you upload gets short cutaways where what you say can be shown, from your Content Library first and then free stock, while your voice carries on. Then captions go on. No AI: footage is matched to your words by how it looks.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      { id: "broll_1", kind: "broll", input: {}, position: { x: 0, y: 0 } },
      step("caption_1", "video-caption", 1),
    ],
    edges: chain("broll_1", "caption_1"),
  },
  {
    id: "clips-with-broll",
    category: "clips",
    name: "Clips With B-Roll",
    description:
      "Every long video that arrives is cut at pauses in speech into clips that fit the platform you pick. Each clip gets cutaways over what is said, from your library and free stock, then captions.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      {
        id: "clips",
        kind: "clips",
        input: { platform: "Instagram Reels" },
        position: { x: 0, y: 0 },
      },
      {
        id: "broll_1",
        kind: "broll",
        input: { often: "busy", seconds: 2 },
        position: { x: NODE_GAP, y: 0 },
      },
      step("caption_1", "video-caption", 2),
    ],
    edges: chain("clips", "broll_1", "caption_1"),
  },
  {
    id: "podcast-package",
    category: "audio",
    name: "Podcast Package",
    description:
      "Upload a recorded episode. Your intro and outro from Settings go on each end, your music plays quietly underneath, the sound is brought to podcast loudness, and you get both the video and an MP3 for the feed.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("intro_outro_1", "recipe-intro-outro", 0),
      step("music_1", "recipe-background-music", 1),
      step("loudness_1", "recipe-loudness", 2),
      step("mp3_1", "media-to-mp3", 3),
    ],
    edges: chain("intro_outro_1", "music_1", "loudness_1", "mp3_1"),
  },
  {
    id: "thumbnail-choices",
    category: "pictures",
    name: "Thumbnail Choices With Your Title",
    description:
      "Each video you upload gives you frames from across it, each with the video's name in a band in your brand colour and font, so you can pick a thumbnail.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [
      step("frames_1", "recipe-frame-choices", 0),
      step("title_1", "recipe-title-on-picture", 1),
    ],
    edges: chain("frames_1", "title_1"),
  },
  {
    id: "reaction-vertical",
    category: "clips",
    name: "Reaction Stacked For Vertical",
    description:
      "Start it with the video you react to and pick your reaction recording. They are stacked top and bottom in a vertical frame, then captioned.",
    group: "workflow",
    trigger: { kind: "manual" },
    nodes: [step("stack_1", "recipe-stack", 0), step("caption_1", "video-caption", 1)],
    edges: chain("stack_1", "caption_1"),
  },
  {
    id: "clip-with-end-card",
    category: "clips",
    name: "Captioned Video With Your End Card",
    description:
      "Each video you upload is captioned and finishes on your card from Settings with a line of your choosing, like a follow prompt.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "video" },
    nodes: [step("caption_1", "video-caption", 0), step("card_1", "recipe-video-card", 1)],
    edges: chain("caption_1", "card_1"),
  },
  ...AD_WORKFLOWS,
  {
    id: "song-teasers-vertical",
    category: "music",
    name: "Song Teasers For Reels And Shorts",
    description:
      "Upload a song. You get three 15 second teasers from different parts of it, so you can test which part grabs people, each made into a vertical video of your cover art with a moving sound wave.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "audio" },
    nodes: [
      step("teasers_1", "recipe-song-teasers", 0),
      step("cover_1", "recipe-cover-art-video", 1, 0, { width: 1080, height: 1920 }),
    ],
    edges: chain("teasers_1", "cover_1"),
  },
  {
    id: "spotify-canvas-from-cover-art",
    category: "music",
    name: "Spotify Canvas From Cover Art",
    description:
      "Upload your cover art. It comes back as an 8 second Spotify Canvas: the art kept whole over a soft blurred copy of itself, slowly zooming in and back out so it loops without a jump. Sized to Spotify's rules, ready to add in Spotify for Artists.",
    group: "workflow",
    trigger: { kind: "upload", fileType: "image" },
    nodes: [step("canvas_1", SPOTIFY_CANVAS_STEP, 0)],
    edges: [],
  },
];
