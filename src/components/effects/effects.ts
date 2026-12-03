import type { StyleEntry } from "@takewon/style-library";

/** Who an entry belongs to, in a word, for its card. */
export function ownerWord(entry: StyleEntry, clients: Record<string, string>): string {
  switch (entry.owner.level) {
    case "builtin":
      return "takewon";
    case "profile":
      return "Yours";
    case "team":
      return "Team";
    case "client":
      return clients[entry.owner.clientId] ?? "Client";
  }
}

export const OWNER_FILTERS = [
  { value: "all", label: "All" },
  { value: "builtin", label: "takewon" },
  { value: "team", label: "Team" },
  { value: "mine", label: "Mine" },
] as const;
export type OwnerFilter = (typeof OWNER_FILTERS)[number]["value"];

export function ownerMatches(entry: StyleEntry, filter: OwnerFilter): boolean {
  if (filter === "all") return true;
  if (filter === "builtin") return entry.owner.level === "builtin";
  if (filter === "mine") return entry.owner.level === "profile";
  return entry.owner.level === "team" || entry.owner.level === "client";
}

/** What a tab says when it holds nothing yet. */
export const EMPTY_TAB: Record<string, string> = {
  looks:
    "No looks yet. Copy the look of a video you like with the Match A Saved Look step, and it shows here.",
  "edit-styles":
    "No edit styles yet. An edit style puts the cut pace, captions, graphics, B-Roll, colour and sound together under one name.",
  kits: "No kits yet. Kits are sets made to go together: captions, titles, transitions, sound, looks, openings, end screens, quote cards, progress bars, audiograms, carousels and thumbnails.",
};

/** Plain words for what fills a piece. */
export const INPUT_WORDS: Record<string, string> = {
  title: "a title",
  subtitle: "a second line",
  words: "a few words",
  number: "a number",
  items: "a list",
  images: "pictures",
  mask: "the speaker's outline",
  logo: "your logo",
};

export const NEED_WORDS: Record<string, string> = {
  cutout: "the speaker cut out from the background",
  outline: "a line drawn around the speaker",
  beat: "the music's beat",
  audio: "the video's sound",
};

export const PLACE_WORDS: Record<string, string> = {
  middle: "the middle",
  bottom: "the bottom",
  side: "the side",
  corner: "a corner",
  top: "the top",
  full: "the whole frame",
};

/** "a, b and c". */
export function listWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The address of an entry's own page. */
export const entryHref = (id: string) => `/effects/view?id=${encodeURIComponent(id)}`;
