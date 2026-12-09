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
];

/** Ready-made automations the demo team has, and runs on its footage so the kits have results. */
export const AUTOMATIONS = [
  // Kits: run once on the footage so their results are in the Library.
  { name: "Branded Thumbnails For Finished Videos", kit: true },
  { name: "Carousel From A Video", kit: true },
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
