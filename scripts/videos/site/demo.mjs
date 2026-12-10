// The demo team the site recordings show, and the footage it works on. The footage is NASA's
// (public domain, images.nasa.gov), so anyone can show it.

export const TEAM = {
  name: "Northlight Media",
  color: "#FF6F61",
  logoUrl:
    "https://raw.githubusercontent.com/hamchowderr/takewon/main/scripts/videos/site/demo/northlight-logo.png",
};

export const FOOTAGE = [
  {
    file: "Meet Zena Cardman.mp4",
    url: "https://images-assets.nasa.gov/video/Crew11CardmanProfile_4K/Crew11CardmanProfile_4K~medium.mp4",
  },
  {
    // 50 seconds of the crew's news conference: the wide shot, then Zena Cardman answering.
    file: "Crew-11 news conference.mp4",
    url: "https://images-assets.nasa.gov/video/iss074m260211914_NASA%E2%80%99s_SpaceX_Crew-11_Post-Flight_News_Conference_260121/iss074m260211914_NASA%E2%80%99s_SpaceX_Crew-11_Post-Flight_News_Conference_260121~medium.mp4",
    from: 1176,
    seconds: 50,
  },
];

/** Ready-made automations the demo team has, and runs on its footage so the kits have results. */
export const AUTOMATIONS = [
  // Kits: run once on the footage so their results are in the Library.
  { name: "Branded Thumbnails For Finished Videos", kit: true },
  { name: "Carousel From A Video", kit: true },
  // Off, so it runs only when started by hand, here on the news conference.
  { name: "Vertical That Follows The Speaker", kit: true, footage: "Crew-11 news conference" },
  // Switched on, so an upload starts it (the hero's live run).
  { name: "Clips For Social", on: true },
  // Follows Clips For Social and puts the team logo on every clip.
  {
    name: "Brand Every Clip",
    on: true,
    follows: "Clips For Social",
    drop: ["Add a card to a video"],
  },
];

/** The short interview a live run uploads: 30 seconds cut from the footage. */
export const SHORT = { file: "Crew interview.mp4", from: 60, seconds: 30 };

/**
 * Automations brought in from a file in demo/, by the name inside it. Clips To Our n8n sends
 * its clips to an address that does not exist, so its runs fail the way a server that is down
 * fails them; it starts only by hand.
 */
export const IMPORTS = [
  { name: "Clips To Our n8n", file: "send-clips.automation.json" },
  // Waits for a yes on its captioned clips: the review videos open one of its reviews.
  { name: "Clips For Approval", file: "clips-for-approval.automation.json" },
];
