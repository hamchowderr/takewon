import { api } from "@convex/_generated/api";
import { fireEvent, screen } from "@testing-library/react";

import { actionOf, answerQuery } from "@/test/convex";

/** Files and setup shared by the Library's tests. */

export function item(
  id: string,
  shortId: string,
  title: string,
  extra: Record<string, unknown> = {},
) {
  return {
    _id: id,
    _creationTime: Date.UTC(2026, 10, 18),
    shortId,
    kind: "video",
    source: "upload",
    title,
    tags: [],
    rating: null,
    duration: 412,
    automationName: null,
    parent: null,
    client: null,
    made: 0,
    searchable: "no",
    from: "computer",
    inReview: false,
    ...extra,
  };
}

export const EPISODE = item("i1", "V1", "Episode 4", {
  made: 2,
  tags: ["pricing"],
  searchable: "ready",
});
export const CLIP = item("i2", "C1", "Episode 4 clip 1", {
  source: "automation",
  automationName: "Podcast clips",
  from: null,
  parent: { _id: "i1", shortId: "V1", title: "Episode 4" },
  rating: 4,
  duration: 45,
});
export const THEME = item("i3", "A1", "Theme", { kind: "audio", duration: 30 });

export const LIBRARY = {
  items: [CLIP, THEME, EPISODE],
  searchNewFiles: false,
  filled: true,
  canChangeSettings: true,
  tags: ["pricing"],
  clients: [],
};

export const ACME = { _id: "c1", name: "Acme Coffee" };

export const DETAIL = {
  ...EPISODE,
  details: { duration: 412, hasVideo: true, width: 1920, height: 1080 },
  runId: null,
  automationId: null,
  transcriptError: null,
  captionFormat: null,
  captionsFor: null,
  children: [CLIP],
  pieces: [
    { start: 0, end: 20, text: "Welcome back to the show." },
    { start: 751, end: 770, text: "Let's talk about pricing." },
  ],
};

/** Opens a tab beside the player (Radix tabs open on the pointer going down). */
export function openItemTab(name: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}

/** Opens the words beside the player: Details open first. */
export function openWords() {
  const tab = screen.queryByRole("tab", { name: /^(Transcript|Captions)$/ });
  if (tab) fireEvent.mouseDown(tab, { button: 0 });
}

/** What every Library test starts from: the list of files and their preview links. */
export function setUpLibrary() {
  window.localStorage.clear();
  answerQuery(api.library.library.list, LIBRARY);
  actionOf(api.library.library.previewLinks).mockImplementation(async (args: unknown) =>
    (args as { itemIds: string[] }).itemIds.map((itemId) => ({
      itemId,
      url: `https://r2.example/${itemId}`,
    })),
  );
}
