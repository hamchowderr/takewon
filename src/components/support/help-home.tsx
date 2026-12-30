"use client";

import { SUPPORT_CATEGORIES, type SupportCategory } from "@convex/lib/supportCategories";
import { ArrowRight, BookOpen, Bot, type LucideIcon, Mail, PlayCircle } from "lucide-react";
import { type ReactNode, useState } from "react";

import { LIST_ROW_LINK, LIST_ROWS } from "@/components/ui/item-list";
import { Segmented } from "@/components/ui/segmented";
import { showAgent } from "@/lib/agent-open";
import { DOCS_URL, WEBHOOK_REFERENCE } from "@/lib/docs-links";
import { cn } from "@/lib/utils";
import { EXPLAINERS, lengthOf, videoUrl } from "@/lib/watch-how";

import { CATEGORY_ICONS, CategoryLabel } from "./categories";
import { listTime } from "./conversation";
import { linkClass, type Request, StatusLabel } from "./help-parts";

function SectionHeading({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="grid gap-1">
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {note && <p className="text-muted-foreground text-sm">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** The person's questions, open ones first, with where each stands. */
export function YourQuestions({
  requests,
  onOpen,
}: {
  requests: Request[];
  onOpen: (ticketId: string) => void;
}) {
  const open = requests.filter((r) => r.status === "open");
  const done = requests.filter((r) => r.status !== "open");
  const [show, setShow] = useState<"open" | "done">(open.length > 0 ? "open" : "done");
  const shown = show === "open" ? open : done;
  const count = (n: number) =>
    n > 0 ? <span className="text-muted-foreground tabular-nums">{n}</span> : null;
  return (
    <section aria-labelledby="your-questions" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="your-questions" className="text-lg font-semibold tracking-tight">
          Your Questions
        </h2>
        <Segmented
          aria-label="Show"
          className="w-fit"
          value={show}
          onValueChange={setShow}
          options={[
            {
              value: "open",
              label: (
                <span className="inline-flex items-center gap-1.5 px-1">
                  Open {count(open.length)}
                </span>
              ),
            },
            {
              value: "done",
              label: (
                <span className="inline-flex items-center gap-1.5 px-1">
                  Solved {count(done.length)}
                </span>
              ),
            },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground py-3 text-sm">
          {show === "open"
            ? "Nothing open. Every question you asked has been solved."
            : "Nothing solved yet."}
        </p>
      ) : (
        <ul className={LIST_ROWS}>
          {shown.map((request) => (
            <RequestRow key={request.id} request={request} onOpen={() => onOpen(request.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RequestRow({ request, onOpen }: { request: Request; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-request={request.unread ? "new" : "seen"}
        className={`${LIST_ROW_LINK} focus-visible:ring-ring/50 grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 text-left outline-none focus-visible:ring-3 md:grid-cols-[minmax(0,1fr)_12rem_11rem_4.5rem]`}
      >
        <span className="grid min-w-0 gap-0.5">
          <span
            className={cn("truncate text-sm", request.unread ? "font-semibold" : "font-medium")}
          >
            {request.subject}
          </span>
          <span className="text-muted-foreground truncate text-sm">{request.preview}</span>
        </span>
        <CategoryLabel category={request.category} className="text-xs max-md:hidden" />
        <StatusLabel request={request} className="max-md:col-start-1 max-md:row-start-2" />
        <span className="text-muted-foreground text-right text-xs tabular-nums max-md:col-start-2 max-md:row-start-1 max-md:self-start">
          {listTime(request.lastMessageAt)}
        </span>
      </button>
    </li>
  );
}

/** Every topic starts a question already filed under it. */
export function Topics({ onPick }: { onPick: (category: SupportCategory) => void }) {
  return (
    <section aria-labelledby="help-topics" className="grid gap-4">
      <div className="grid gap-1">
        <h2 id="help-topics" className="text-lg font-semibold tracking-tight">
          What Do You Need Help With?
        </h2>
        <p className="text-muted-foreground text-sm">
          Pick a topic and write your question. It goes to the right person straight away.
        </p>
      </div>
      {/* Nine topics: three rows of three on a wide screen; in two columns the last one,
          Something Else, takes the whole row so none sits alone beside a gap. */}
      <ul className="-mx-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {SUPPORT_CATEGORIES.map((category) => {
          const Icon = CATEGORY_ICONS[category.id];
          return (
            <li key={category.id} className="sm:max-lg:last:odd:col-span-2">
              <button
                type="button"
                onClick={() => onPick(category.id)}
                data-topic={category.id}
                className="group hover:bg-muted/70 focus-visible:ring-ring/50 flex h-full w-full items-start gap-3 rounded-xl px-3 py-3 text-left outline-none transition-colors focus-visible:ring-3"
              >
                <span className="bg-foreground/[0.055] text-foreground/80 grid size-9 shrink-0 place-items-center rounded-lg transition-colors group-hover:bg-background">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="grid min-w-0 gap-0.5 pt-0.5">
                  <span className="text-sm font-medium">{category.title}</span>
                  <span className="text-muted-foreground text-[13px] leading-snug">
                    {category.hint}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Way({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
      <Icon className="text-foreground/80 size-5" aria-hidden="true" />
      <h3 className="pt-1 text-sm font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm leading-relaxed">{children}</p>
      <div className="pt-1 text-sm">{action}</div>
    </div>
  );
}

/**
 * The other ways in: the assistant, which can often fix things at once and opens a
 * question here when it can't; the how-to videos; and email.
 */
export function OtherWays({ email }: { email: string | null }) {
  const [watching, setWatching] = useState(false);
  return (
    <section aria-labelledby="other-ways" className="grid gap-6" data-other-ways>
      <SectionHeading id="other-ways" title="Other Ways to Reach Us" />
      <div
        className={cn(
          "grid gap-x-10 gap-y-8",
          email ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3",
        )}
      >
        <Way
          icon={Bot}
          title="The Assistant"
          action={
            <button type="button" onClick={() => showAgent(true)} className={linkClass}>
              Ask the Assistant
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          }
        >
          It can often fix it right away, and opens a question here for you when it can&apos;t.
        </Way>
        <Way
          icon={PlayCircle}
          title="How-To Videos"
          action={
            <button
              type="button"
              onClick={() => setWatching(!watching)}
              aria-expanded={watching}
              aria-controls="help-videos"
              className={linkClass}
            >
              {watching ? "Hide the Videos" : "Watch the Videos"}
              <ArrowRight
                className={cn("size-3.5 transition-transform", watching && "rotate-90")}
                aria-hidden="true"
              />
            </button>
          }
        >
          Short videos on every part of takewon, from your first automation to approvals.
        </Way>
        <Way
          icon={BookOpen}
          title="Docs and API"
          action={
            <span className="flex flex-col items-start gap-1">
              <a href={DOCS_URL} target="_blank" rel="noopener" className={linkClass}>
                Read the Docs
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </a>
              <a href={WEBHOOK_REFERENCE} target="_blank" rel="noopener" className={linkClass}>
                Webhook Reference
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </a>
            </span>
          }
        >
          How takewon works, calling an automation from another app, and connecting AI apps through
          MCP.
        </Way>
        {email && (
          <Way
            icon={Mail}
            title="Email"
            action={
              <a href={`mailto:${email}`} className={linkClass}>
                {email}
              </a>
            }
          >
            Rather write from your inbox? Answers come back there too.
          </Way>
        )}
      </div>
      {watching && <HelpVideos />}
    </section>
  );
}

/**
 * Every how-to video, playing in the page: the one picked on the left, the full list
 * beside it. It opens in place and pushes nothing aside; Watch how in the bar along the
 * top stays the way to see a page's own videos, so Get Help has this one place only.
 */
function HelpVideos() {
  const [playing, setPlaying] = useState(EXPLAINERS[0].slug);
  const current = EXPLAINERS.find((video) => video.slug === playing) ?? EXPLAINERS[0];
  return (
    <div
      id="help-videos"
      role="region"
      aria-label="How-To Videos"
      className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
    >
      <div className="grid content-start gap-3">
        {/* The videos' captions are drawn into the picture, so they need no captions track. */}
        <video
          key={current.slug}
          src={videoUrl(current.slug)}
          controls
          playsInline
          preload="metadata"
          className="aspect-video w-full rounded-xl bg-black"
        />
        <p className="text-sm font-medium">
          {current.title}{" "}
          <span className="text-muted-foreground font-normal tabular-nums">
            {lengthOf(current.seconds)}
          </span>
        </p>
      </div>
      <ul
        aria-label="All videos"
        className="-mx-2 grid max-h-[26rem] content-start gap-0.5 overflow-y-auto"
      >
        {EXPLAINERS.map((video) => (
          <li key={video.slug}>
            <button
              type="button"
              onClick={() => setPlaying(video.slug)}
              aria-current={video.slug === current.slug ? "true" : undefined}
              className={cn(
                "focus-visible:ring-ring/50 flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-3",
                video.slug === current.slug ? "row-selected" : "hover:bg-muted/70",
              )}
            >
              <span className="truncate">{video.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {lengthOf(video.seconds)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
