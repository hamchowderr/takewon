"use client";

import { api } from "@convex/_generated/api";
import { statusLabel } from "@takewon/review-core";
import { useQuery } from "convex/react";
import { Check, Workflow } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

import { isStill } from "./clip-stage";

type Listed = NonNullable<ReturnType<typeof useQuery<typeof api.review.reviews.list>>>[number];

const opened = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function count(amount: number, one: string, many: string) {
  return `${amount} ${amount === 1 ? one : many}`;
}

/** One clip's picture in a review's strip: a still as itself, a video as its first frame. */
function Cover({ url }: { url: string }) {
  return (
    <span className="flex aspect-[9/16] h-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black">
      {isStill(url) ? (
        // The file sits in the team's own storage, so there is nothing for Next to resize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <video
          src={`${url}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-hidden="true"
          className="size-full object-cover"
        />
      )}
    </span>
  );
}

/** How many clip pictures a card shows before it says how many more there are. */
const SHOWN = 3;

/** A review as a compact card: a strip of its clips, what it is, and where it stands. */
function ReviewCard({ review }: { review: Listed }) {
  // A backend older than this screen sends only the first clip's picture.
  const covers: string[] = (review.covers ?? (review.cover ? [review.cover] : [])).slice(0, SHOWN);
  const more = review.clips - covers.length;
  const comments =
    review.comments === 0
      ? "no comments"
      : review.open === 0
        ? "all comments resolved"
        : `${review.open} to resolve`;
  return (
    <li className="min-w-0">
      <Link
        href={`/review/${review._id}`}
        transitionTypes={["nav-forward"]}
        className="group hover:bg-muted focus-visible:ring-ring/50 flex h-full flex-col gap-3 rounded-xl bg-surface p-3 outline-none transition-colors focus-visible:ring-3"
      >
        <span
          data-strip=""
          className="bg-background flex h-40 items-stretch justify-center gap-1.5 overflow-hidden rounded-lg p-1.5"
        >
          {covers.map((url, at) => (
            <Cover key={`${at}:${url}`} url={url} />
          ))}
          {more > 0 && (
            <span className="text-muted-foreground flex aspect-[9/16] h-full items-center justify-center rounded-lg bg-muted text-sm font-medium">
              +{more}
            </span>
          )}
        </span>

        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="line-clamp-2 text-sm leading-snug font-medium">{review.title}</span>
          <span className="text-muted-foreground text-xs">
            {count(review.clips, "clip", "clips")} · {comments}
          </span>
          <span className="text-muted-foreground text-xs">
            Opened {opened.format(review.createdAt)}
          </span>
        </span>

        <span className="flex flex-wrap items-center gap-2">
          <Badge
            variant={
              review.status === "open"
                ? "secondary"
                : review.status === "approved"
                  ? "default"
                  : "destructive"
            }
          >
            {review.status === "approved" && <Check />}
            {statusLabel(review.status)}
          </Badge>
          {review.fromRun && (
            <Badge variant="outline">
              <Workflow />
              From an automation
            </Badge>
          )}
        </span>
      </Link>
    </li>
  );
}

function Section({ title, reviews, empty }: { title: string; reviews: Listed[]; empty?: string }) {
  if (reviews.length === 0 && !empty) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="flex items-baseline gap-2 text-sm font-semibold">
        {title}
        <span className="text-muted-foreground font-normal">{reviews.length}</span>
      </h2>
      {reviews.length === 0 ? (
        <p className="text-muted-foreground rounded-xl bg-surface px-4 py-3 text-sm">{empty}</p>
      ) : (
        <ul className="reveal grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {reviews.map((review) => (
            <ReviewCard key={review._id} review={review} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReviewsView() {
  const team = useActiveTeam();
  const reviews = useQuery(api.review.reviews.list, { organizationId: team.id });

  const waiting = reviews?.filter((review) => review.status === "open") ?? [];
  const decided = reviews?.filter((review) => review.status !== "open") ?? [];
  // Counted on every review, decided ones too, as each card counts its own.
  const toResolve = (reviews ?? []).reduce((sum, review) => sum + review.open, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Review</h1>
          <p className="text-muted-foreground max-w-prose text-sm">
            Watch clips together, leave notes on the exact moment, and approve what is ready.
          </p>
        </div>
        {reviews !== undefined && reviews.length > 0 && (
          <dl aria-label="At a glance" className="flex gap-2">
            {[
              ["Waiting for a decision", waiting.length],
              ["Comments to resolve", toResolve],
              ["Decided", decided.length],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col rounded-xl bg-surface px-4 py-2.5">
                <dt className="text-muted-foreground text-xs">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {reviews === undefined ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : reviews.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6">
          <p className="text-muted-foreground max-w-prose text-sm">
            Nothing to review yet. A review opens by itself when an automation reaches an approval
            step, and you can send any finished files here from Files.
          </p>
          <div className="flex gap-2">
            <Button asChild size="sm">
              <Link href="/library?tab=made">Go to Library</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/automations">Automations</Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Section
            title="Waiting for a decision"
            reviews={waiting}
            empty="Nothing is waiting for a decision right now."
          />
          <Section title="Decided" reviews={decided} />
        </>
      )}
    </>
  );
}
