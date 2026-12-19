import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import userEvent from "@testing-library/user-event";

import { answerQuery, present } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { ReviewRoom } from "./review-room";

/** A review, its people and its comments, shared by the review room's tests. */
export const REVIEW = "rev_1" as Id<"reviews">;

const people = [
  { id: "u1", name: "Jordan Lee", image: null },
  { id: "u2", name: "Maya Ortiz", image: null },
  { id: "u3", name: "Dev Patel", image: null },
];

export const room = (over: Record<string, unknown> = {}) => ({
  _id: REVIEW,
  organizationId: TEAM.id,
  title: "Weekly clips",
  status: "open",
  createdAt: 1_700_000_000_000,
  decidedBy: null,
  decidedAt: null,
  holdsRun: false,
  fromRun: false,
  clips: [
    {
      _id: "clip_a",
      title: "Opening hello",
      versions: [{ url: "https://files.example/a.mp4", addedAt: 1 }],
      comments: 0,
      open: 0,
    },
    {
      _id: "clip_b",
      title: "Why the station matters",
      versions: [
        { url: "https://files.example/b.mp4", addedAt: 1 },
        { url: "https://files.example/b-v2.mp4", addedAt: 2 },
      ],
      comments: 3,
      open: 2,
    },
  ],
  ...over,
});

export const note = (over: Record<string, unknown>) => ({
  parentId: null,
  version: 1,
  time: 0,
  body: "",
  authorId: "u2",
  authorName: "Maya Ortiz",
  createdAt: 1_700_000_000_000,
  resolved: false,
  mine: false,
  agent: null,
  ...over,
});

export const NOTES: Record<string, unknown[]> = {
  clip_a: [],
  clip_b: [
    note({ id: "n1", version: 1, time: 2, body: "On version one" }),
    note({ id: "n2", version: 2, time: 1, body: "On version two" }),
  ],
};

/** The options the Undo toast is shown with. */
export type UndoToast = {
  duration: number;
  action: { label: string; onClick: () => void };
  onAutoClose: () => void;
  onDismiss: () => void;
};

export function open(review: unknown = room(), focus?: { clip?: string; comment?: string }) {
  answerQuery(api.review.reviews.get, review);
  answerQuery(api.review.reviews.people, { me: "u1", people });
  answerQuery(
    api.review.reviews.comments,
    (args: Record<string, unknown>) => NOTES[args.clipId as string] ?? [],
  );
  const view = renderInApp(<ReviewRoom reviewId={REVIEW} focus={focus} />);
  return { ...view, user: userEvent.setup() };
}

export const video = (container: HTMLElement) =>
  container.querySelector<HTMLVideoElement>('section[aria-label="Clip"] video')!;

/** Every review room test starts with the person themself in the room. */
export function setUpReviewRoom() {
  present.push({ userId: "u1", online: true, lastDisconnected: 0 });
}
